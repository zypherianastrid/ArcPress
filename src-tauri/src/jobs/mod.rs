use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Instant;

use parking_lot::{Condvar, Mutex};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::error::{ArchiveError, ErrorPayload};

const PROGRESS_INTERVAL_MS: u64 = 34; // ~30 updates/sec max
const MAX_RETAINED_JOBS: usize = 128;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum JobStatus {
    Queued,
    Running,
    Paused,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum JobKind {
    Create,
    Extract,
    Test,
    Convert,
    Merge,
    Checksum,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct JobProgressEvent {
    pub job_id: String,
    pub kind: JobKind,
    pub title: String,
    pub status: JobStatus,
    pub percent: f64,
    #[ts(type = "number")]
    pub processed_bytes: u64,
    #[ts(type = "number")]
    pub total_bytes: u64,
    pub speed_bytes_per_sec: f64,
    #[ts(type = "number | null")]
    pub eta_seconds: Option<u64>,
    pub current_file: Option<String>,
    pub output_path: Option<String>,
    pub error: Option<ErrorPayload>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct JobSnapshot {
    pub job_id: String,
    pub kind: JobKind,
    pub title: String,
    pub status: JobStatus,
    pub percent: f64,
    #[ts(type = "number")]
    pub processed_bytes: u64,
    #[ts(type = "number")]
    pub total_bytes: u64,
    pub speed_bytes_per_sec: f64,
    #[ts(type = "number | null")]
    pub eta_seconds: Option<u64>,
    pub current_file: Option<String>,
    pub output_path: Option<String>,
    pub error: Option<ErrorPayload>,
}

impl From<&JobProgressEvent> for JobSnapshot {
    fn from(ev: &JobProgressEvent) -> Self {
        Self {
            job_id: ev.job_id.clone(),
            kind: ev.kind,
            title: ev.title.clone(),
            status: ev.status,
            percent: ev.percent,
            processed_bytes: ev.processed_bytes,
            total_bytes: ev.total_bytes,
            speed_bytes_per_sec: ev.speed_bytes_per_sec,
            eta_seconds: ev.eta_seconds,
            current_file: ev.current_file.clone(),
            output_path: ev.output_path.clone(),
            error: ev.error.clone(),
        }
    }
}

pub type ProgressSink = Arc<dyn Fn(JobProgressEvent) + Send + Sync>;

struct JobControlInternal {
    cancel_flag: AtomicBool,
    paused_flag: AtomicBool,
    pause_lock: Mutex<bool>,
    pause_cv: Condvar,
}

type StateUpdater = Arc<dyn Fn(&JobProgressEvent) + Send + Sync>;
type JobTaskFn = Box<dyn FnOnce(&JobContext) -> Result<(u64, u64, Option<String>), ArchiveError> + Send>;

/// Execution context passed to archive engines for cancellation, pause/resume,
/// and lock-free throttled progress reporting.
pub struct JobContext {
    pub job_id: String,
    pub kind: JobKind,
    pub title: String,
    control: Arc<JobControlInternal>,
    start_time: Instant,
    last_emit_ms: AtomicU64,
    sink: ProgressSink,
    state_updater: Option<StateUpdater>,
}

impl JobContext {
    pub fn standalone(
        job_id: impl Into<String>,
        kind: JobKind,
        title: impl Into<String>,
        sink: ProgressSink,
    ) -> Self {
        Self {
            job_id: job_id.into(),
            kind,
            title: title.into(),
            control: Arc::new(JobControlInternal {
                cancel_flag: AtomicBool::new(false),
                paused_flag: AtomicBool::new(false),
                pause_lock: Mutex::new(false),
                pause_cv: Condvar::new(),
            }),
            start_time: Instant::now(),
            last_emit_ms: AtomicU64::new(u64::MAX),
            sink,
            state_updater: None,
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.control.cancel_flag.load(Ordering::Acquire)
    }

    pub fn request_cancel(&self) {
        self.control.cancel_flag.store(true, Ordering::Release);
        self.control.paused_flag.store(false, Ordering::Release);
        let mut paused = self.control.pause_lock.lock();
        *paused = false;
        self.control.pause_cv.notify_all();
    }

    /// [OPTIMASI-PERF] Lock-free fast path when active; blocks only while paused.
    pub fn check_point(&self) -> Result<(), ArchiveError> {
        if self.is_cancelled() {
            return Err(ArchiveError::Cancelled);
        }

        if !self.control.paused_flag.load(Ordering::Acquire) {
            return Ok(());
        }

        let mut paused = self.control.pause_lock.lock();
        while *paused {
            if self.is_cancelled() {
                return Err(ArchiveError::Cancelled);
            }
            self.control.pause_cv.wait(&mut paused);
        }

        if self.is_cancelled() {
            return Err(ArchiveError::Cancelled);
        }

        Ok(())
    }

    /// [OPTIMASI-PERF] Lock-free throttled progress emission safe across parallel worker threads.
    pub fn report_progress(&self, processed_bytes: u64, total_bytes: u64, current_file: Option<&str>) {
        let elapsed_dur = self.start_time.elapsed();
        let elapsed_ms = elapsed_dur.as_millis() as u64;
        let prev = self.last_emit_ms.load(Ordering::Relaxed);
        if prev != u64::MAX && elapsed_ms.saturating_sub(prev) < PROGRESS_INTERVAL_MS {
            return;
        }
        if self
            .last_emit_ms
            .compare_exchange(prev, elapsed_ms, Ordering::Relaxed, Ordering::Relaxed)
            .is_err()
        {
            return;
        }

        let elapsed = elapsed_dur.as_secs_f64().max(0.001);
        let speed = processed_bytes as f64 / elapsed;
        let percent = if total_bytes > 0 {
            ((processed_bytes as f64 / total_bytes as f64) * 100.0).min(99.9)
        } else {
            0.0
        };
        let eta_seconds = if total_bytes > processed_bytes && speed > 1.0 {
            Some(((total_bytes - processed_bytes) as f64 / speed).ceil() as u64)
        } else {
            None
        };

        let event = JobProgressEvent {
            job_id: self.job_id.clone(),
            kind: self.kind,
            title: self.title.clone(),
            status: JobStatus::Running,
            percent,
            processed_bytes,
            total_bytes,
            speed_bytes_per_sec: speed,
            eta_seconds,
            current_file: current_file.map(|s| s.to_string()),
            output_path: None,
            error: None,
        };

        if let Some(updater) = &self.state_updater {
            updater(&event);
        }
        (self.sink)(event);
    }

    pub fn emit_terminal(
        &self,
        status: JobStatus,
        processed_bytes: u64,
        total_bytes: u64,
        output_path: Option<String>,
        error: Option<ErrorPayload>,
    ) {
        let elapsed = self.start_time.elapsed().as_secs_f64().max(0.001);
        let speed = processed_bytes as f64 / elapsed;
        let percent = match status {
            JobStatus::Completed => 100.0,
            _ if total_bytes > 0 => ((processed_bytes as f64 / total_bytes as f64) * 100.0).min(100.0),
            _ => 0.0,
        };

        let event = JobProgressEvent {
            job_id: self.job_id.clone(),
            kind: self.kind,
            title: self.title.clone(),
            status,
            percent,
            processed_bytes,
            total_bytes,
            speed_bytes_per_sec: speed,
            eta_seconds: if status == JobStatus::Completed { Some(0) } else { None },
            current_file: None,
            output_path,
            error,
        };

        if let Some(updater) = &self.state_updater {
            updater(&event);
        }
        (self.sink)(event);
    }
}

struct PendingJob {
    job_id: String,
    kind: JobKind,
    title: String,
    control: Arc<JobControlInternal>,
    sink: ProgressSink,
    task: JobTaskFn,
}

struct JobEntryMeta {
    control: Arc<JobControlInternal>,
    sink: ProgressSink,
}

struct SchedulerInner {
    active_count: usize,
    queue: VecDeque<PendingJob>,
    order: VecDeque<String>,
    snapshots: HashMap<String, JobSnapshot>,
    controls: HashMap<String, JobEntryMeta>,
}

impl SchedulerInner {
    // [OPTIMASI-06] Evict oldest finished jobs so snapshot/control maps stay bounded
    fn prune_old_terminal(&mut self) {
        while self.snapshots.len() > MAX_RETAINED_JOBS {
            let Some(oldest_id) = self.order.pop_front() else {
                break;
            };
            let is_terminal = self.snapshots.get(&oldest_id).is_some_and(|s| {
                matches!(
                    s.status,
                    JobStatus::Completed | JobStatus::Failed | JobStatus::Cancelled
                )
            });
            if is_terminal {
                self.snapshots.remove(&oldest_id);
                self.controls.remove(&oldest_id);
            } else {
                self.order.push_back(oldest_id);
                break;
            }
        }
    }
}

/// Manages concurrent archive jobs, queue scheduling, pause/resume, and cancellation.
pub struct JobManager {
    max_concurrency: Arc<AtomicUsize>,
    inner: Arc<(Mutex<SchedulerInner>, Condvar)>,
}

impl Default for JobManager {
    fn default() -> Self {
        Self::new(2)
    }
}

impl JobManager {
    pub fn new(max_concurrency: usize) -> Self {
        let inner = Arc::new((
            Mutex::new(SchedulerInner {
                active_count: 0,
                queue: VecDeque::new(),
                order: VecDeque::new(),
                snapshots: HashMap::new(),
                controls: HashMap::new(),
            }),
            Condvar::new(),
        ));

        Self {
            max_concurrency: Arc::new(AtomicUsize::new(max_concurrency.clamp(1, 16))),
            inner,
        }
    }

    pub fn set_max_concurrency(&self, n: usize) {
        self.max_concurrency.store(n.clamp(1, 16), Ordering::Release);
        self.dispatch_ready();
    }

    pub fn max_concurrency(&self) -> usize {
        self.max_concurrency.load(Ordering::Acquire)
    }

    pub fn submit<F>(&self, kind: JobKind, title: String, sink: ProgressSink, work: F) -> String
    where
        F: FnOnce(&JobContext) -> Result<(u64, u64, Option<String>), ArchiveError> + Send + 'static,
    {
        let job_id = Uuid::new_v4().to_string();
        let control = Arc::new(JobControlInternal {
            cancel_flag: AtomicBool::new(false),
            paused_flag: AtomicBool::new(false),
            pause_lock: Mutex::new(false),
            pause_cv: Condvar::new(),
        });

        let queued_event = JobProgressEvent {
            job_id: job_id.clone(),
            kind,
            title: title.clone(),
            status: JobStatus::Queued,
            percent: 0.0,
            processed_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0.0,
            eta_seconds: None,
            current_file: None,
            output_path: None,
            error: None,
        };

        {
            let (lock, _) = &*self.inner;
            let mut state = lock.lock();
            state.order.push_back(job_id.clone());
            state
                .snapshots
                .insert(job_id.clone(), JobSnapshot::from(&queued_event));
            state.controls.insert(
                job_id.clone(),
                JobEntryMeta {
                    control: Arc::clone(&control),
                    sink: Arc::clone(&sink),
                },
            );
            state.queue.push_back(PendingJob {
                job_id: job_id.clone(),
                kind,
                title,
                control,
                sink: Arc::clone(&sink),
                task: Box::new(work),
            });
            state.prune_old_terminal();
        }

        (sink)(queued_event);
        self.dispatch_ready();
        job_id
    }

    fn dispatch_ready(&self) {
        let max = self.max_concurrency.load(Ordering::Acquire);
        let mut to_run = Vec::new();

        {
            let (lock, _) = &*self.inner;
            let mut state = lock.lock();
            while state.active_count < max {
                let Some(job) = state.queue.pop_front() else {
                    break;
                };
                if job.control.cancel_flag.load(Ordering::Acquire) {
                    Self::mark_cancelled_locked(&mut state, &job);
                    continue;
                }
                state.active_count += 1;
                if let Some(snap) = state.snapshots.get_mut(&job.job_id) {
                    snap.status = JobStatus::Running;
                }
                to_run.push(job);
            }
        }

        for job in to_run {
            let manager_inner = Arc::clone(&self.inner);
            let max_conc = Arc::clone(&self.max_concurrency);
            std::thread::spawn(move || {
                Self::run_worker_loop(manager_inner, max_conc, job);
            });
        }
    }

    fn mark_cancelled_locked(state: &mut SchedulerInner, job: &PendingJob) {
        if let Some(snap) = state.snapshots.get_mut(&job.job_id) {
            snap.status = JobStatus::Cancelled;
        }
        let ev = JobProgressEvent {
            job_id: job.job_id.clone(),
            kind: job.kind,
            title: job.title.clone(),
            status: JobStatus::Cancelled,
            percent: 0.0,
            processed_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0.0,
            eta_seconds: None,
            current_file: None,
            output_path: None,
            error: Some(ArchiveError::Cancelled.to_payload()),
        };
        (job.sink)(ev);
    }

    // [OPTIMASI-06] Single unified worker loop reading live max_concurrency AtomicUsize cleanly
    fn run_worker_loop(
        manager_inner: Arc<(Mutex<SchedulerInner>, Condvar)>,
        max_conc: Arc<AtomicUsize>,
        mut current: PendingJob,
    ) {
        crate::engine::perf::set_background_worker_priority();
        loop {
            let now = Instant::now();
            let state_inner = Arc::clone(&manager_inner);
            let state_updater: Arc<dyn Fn(&JobProgressEvent) + Send + Sync> =
                Arc::new(move |ev: &JobProgressEvent| {
                    let (lock, _) = &*state_inner;
                    let mut guard = lock.lock();
                    guard.snapshots.insert(ev.job_id.clone(), JobSnapshot::from(ev));
                });

            let ctx = JobContext {
                job_id: current.job_id.clone(),
                kind: current.kind,
                title: current.title.clone(),
                control: current.control,
                start_time: now,
                last_emit_ms: AtomicU64::new(u64::MAX),
                sink: current.sink,
                state_updater: Some(state_updater),
            };

            match (current.task)(&ctx) {
                Ok((processed, total, out)) => {
                    ctx.emit_terminal(JobStatus::Completed, processed, total, out, None);
                }
                Err(ArchiveError::Cancelled) => {
                    ctx.emit_terminal(
                        JobStatus::Cancelled,
                        0,
                        0,
                        None,
                        Some(ArchiveError::Cancelled.to_payload()),
                    );
                }
                Err(err) => {
                    ctx.emit_terminal(JobStatus::Failed, 0, 0, None, Some(err.to_payload()));
                }
            }

            let next_opt = {
                let (lock, cv) = &*manager_inner;
                let mut state = lock.lock();
                state.active_count = state.active_count.saturating_sub(1);
                cv.notify_all();
                let limit = max_conc.load(Ordering::Acquire);
                let mut picked = None;
                while state.active_count < limit {
                    let Some(candidate) = state.queue.pop_front() else {
                        break;
                    };
                    if candidate.control.cancel_flag.load(Ordering::Acquire) {
                        Self::mark_cancelled_locked(&mut state, &candidate);
                        continue;
                    }
                    state.active_count += 1;
                    if let Some(snap) = state.snapshots.get_mut(&candidate.job_id) {
                        snap.status = JobStatus::Running;
                    }
                    picked = Some(candidate);
                    break;
                }
                picked
            };

            match next_opt {
                Some(n) => current = n,
                None => return,
            }
        }
    }

    fn emit_status_transition(&self, state: &mut SchedulerInner, job_id: &str, to: JobStatus) {
        let Some(snap) = state.snapshots.get_mut(job_id) else {
            return;
        };
        snap.status = to;
        if let Some(meta) = state.controls.get(job_id) {
            let ev = JobProgressEvent {
                job_id: snap.job_id.clone(),
                kind: snap.kind,
                title: snap.title.clone(),
                status: snap.status,
                percent: snap.percent,
                processed_bytes: snap.processed_bytes,
                total_bytes: snap.total_bytes,
                speed_bytes_per_sec: snap.speed_bytes_per_sec,
                eta_seconds: snap.eta_seconds,
                current_file: snap.current_file.clone(),
                output_path: snap.output_path.clone(),
                error: snap.error.clone(),
            };
            (meta.sink)(ev);
        }
    }

    pub fn pause_job(&self, job_id: &str) -> Result<(), ArchiveError> {
        let (lock, _) = &*self.inner;
        let mut state = lock.lock();
        let ctrl = state
            .controls
            .get(job_id)
            .ok_or_else(|| ArchiveError::JobNotFound(job_id.to_string()))?
            .control
            .clone();
        ctrl.paused_flag.store(true, Ordering::Release);
        {
            let mut paused = ctrl.pause_lock.lock();
            *paused = true;
        }
        let should_emit = state
            .snapshots
            .get(job_id)
            .is_some_and(|s| s.status == JobStatus::Running);
        if should_emit {
            self.emit_status_transition(&mut state, job_id, JobStatus::Paused);
        }
        Ok(())
    }

    pub fn resume_job(&self, job_id: &str) -> Result<(), ArchiveError> {
        let (lock, _) = &*self.inner;
        let mut state = lock.lock();
        let ctrl = state
            .controls
            .get(job_id)
            .ok_or_else(|| ArchiveError::JobNotFound(job_id.to_string()))?
            .control
            .clone();
        ctrl.paused_flag.store(false, Ordering::Release);
        {
            let mut paused = ctrl.pause_lock.lock();
            *paused = false;
            ctrl.pause_cv.notify_all();
        }
        let should_emit = state
            .snapshots
            .get(job_id)
            .is_some_and(|s| s.status == JobStatus::Paused);
        if should_emit {
            self.emit_status_transition(&mut state, job_id, JobStatus::Running);
        }
        Ok(())
    }

    pub fn cancel_job(&self, job_id: &str) -> Result<(), ArchiveError> {
        let (lock, _) = &*self.inner;
        let state = lock.lock();
        let ctrl = state
            .controls
            .get(job_id)
            .ok_or_else(|| ArchiveError::JobNotFound(job_id.to_string()))?
            .control
            .clone();
        ctrl.cancel_flag.store(true, Ordering::Release);
        ctrl.paused_flag.store(false, Ordering::Release);
        let mut paused = ctrl.pause_lock.lock();
        *paused = false;
        ctrl.pause_cv.notify_all();
        Ok(())
    }

    pub fn list_jobs(&self) -> Vec<JobSnapshot> {
        let (lock, _) = &*self.inner;
        let state = lock.lock();
        state.snapshots.values().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use std::time::Duration;

    #[test]
    fn throttles_progress_events_and_emits_terminal() {
        let count = Arc::new(AtomicUsize::new(0));
        let count_c = Arc::clone(&count);
        let ctx = JobContext::standalone(
            "job-1",
            JobKind::Create,
            "Test Job",
            Arc::new(move |_| {
                count_c.fetch_add(1, Ordering::Relaxed);
            }),
        );

        for i in 0..500 {
            ctx.report_progress(i, 500, Some("file.txt"));
        }
        let mid_count = count.load(Ordering::Relaxed);
        assert!(mid_count <= 3, "Expected throttled events, got {mid_count}");
        ctx.emit_terminal(JobStatus::Completed, 500, 500, Some("out.zip".into()), None);
        assert_eq!(count.load(Ordering::Relaxed), mid_count + 1);
    }

    #[test]
    fn manager_runs_concurrent_and_cancels_cleanly() {
        let manager = JobManager::new(1);
        let events = Arc::new(Mutex::new(Vec::<JobProgressEvent>::new()));
        let ev1 = Arc::clone(&events);
        let ev2 = Arc::clone(&events);

        let id1 = manager.submit(
            JobKind::Create,
            "Job 1".into(),
            Arc::new(move |e| ev1.lock().push(e)),
            |ctx| {
                for _ in 0..20 {
                    ctx.check_point()?;
                    std::thread::sleep(Duration::from_millis(5));
                }
                Ok((100, 100, Some("a.zip".into())))
            },
        );

        let id2 = manager.submit(
            JobKind::Extract,
            "Job 2".into(),
            Arc::new(move |e| ev2.lock().push(e)),
            |ctx| {
                ctx.check_point()?;
                Ok((50, 50, Some("b".into())))
            },
        );

        assert!(manager.cancel_job(&id2).is_ok());

        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            let jobs = manager.list_jobs();
            let s1 = jobs.iter().find(|j| j.job_id == id1).map(|j| j.status);
            let s2 = jobs.iter().find(|j| j.job_id == id2).map(|j| j.status);
            if matches!(s1, Some(JobStatus::Completed))
                && matches!(s2, Some(JobStatus::Cancelled))
            {
                break;
            }
            if Instant::now() > deadline {
                panic!("Timed out waiting for jobs: s1={s1:?}, s2={s2:?}");
            }
            std::thread::sleep(Duration::from_millis(15));
        }
    }
}
