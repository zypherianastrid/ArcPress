use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::error::{ArchiveError, ErrorPayload};

const PROGRESS_INTERVAL: Duration = Duration::from_millis(34); // ~30 updates/sec max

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
    pause_lock: Mutex<bool>,
    pause_cv: Condvar,
}

/// Execution context passed to archive engines for cancellation, pause/resume,
/// and throttled progress reporting.
pub struct JobContext {
    pub job_id: String,
    pub kind: JobKind,
    pub title: String,
    control: Arc<JobControlInternal>,
    start_time: Instant,
    last_emit: Mutex<Instant>,
    sink: ProgressSink,
    state_updater: Option<Arc<dyn Fn(&JobProgressEvent) + Send + Sync>>,
}

impl JobContext {
    pub fn standalone(job_id: impl Into<String>, kind: JobKind, title: impl Into<String>, sink: ProgressSink) -> Self {
        let now = Instant::now();
        Self {
            job_id: job_id.into(),
            kind,
            title: title.into(),
            control: Arc::new(JobControlInternal {
                cancel_flag: AtomicBool::new(false),
                pause_lock: Mutex::new(false),
                pause_cv: Condvar::new(),
            }),
            start_time: now,
            last_emit: Mutex::new(now.checked_sub(PROGRESS_INTERVAL).unwrap_or(now)),
            sink,
            state_updater: None,
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.control.cancel_flag.load(Ordering::Acquire)
    }

    pub fn request_cancel(&self) {
        self.control.cancel_flag.store(true, Ordering::Release);
        let mut paused = self.control.pause_lock.lock().expect("pause mutex");
        *paused = false;
        self.control.pause_cv.notify_all();
    }

    /// Checks cancellation and blocks cleanly while paused.
    pub fn check_point(&self) -> Result<(), ArchiveError> {
        if self.is_cancelled() {
            return Err(ArchiveError::Cancelled);
        }

        let mut paused = self.control.pause_lock.lock().expect("pause mutex");
        while *paused {
            if self.is_cancelled() {
                return Err(ArchiveError::Cancelled);
            }
            paused = self.control.pause_cv.wait(paused).expect("pause condvar");
        }

        if self.is_cancelled() {
            return Err(ArchiveError::Cancelled);
        }

        Ok(())
    }

    /// Emits a progress update throttled to at most ~30 updates/sec.
    pub fn report_progress(&self, processed_bytes: u64, total_bytes: u64, current_file: Option<&str>) {
        let now = Instant::now();
        {
            let mut last = self.last_emit.lock().expect("last_emit mutex");
            if now.duration_since(*last) < PROGRESS_INTERVAL {
                return;
            }
            *last = now;
        }

        let elapsed = now.duration_since(self.start_time).as_secs_f64().max(0.001);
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
    task: Box<dyn FnOnce(&JobContext) -> Result<(u64, u64, Option<String>), ArchiveError> + Send>,
}

struct SchedulerInner {
    active_count: usize,
    queue: VecDeque<PendingJob>,
    snapshots: HashMap<String, JobSnapshot>,
    controls: HashMap<String, Arc<JobControlInternal>>,
}

/// Manages concurrent archive jobs, queue scheduling, pause/resume, and cancellation.
pub struct JobManager {
    max_concurrency: AtomicUsize,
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
                snapshots: HashMap::new(),
                controls: HashMap::new(),
            }),
            Condvar::new(),
        ));

        let manager = Self {
            max_concurrency: AtomicUsize::new(max_concurrency.max(1)),
            inner,
        };
        manager.spawn_dispatcher();
        manager
    }

    fn spawn_dispatcher(&self) {
        let shared = Arc::clone(&self.inner);
        let max_conc_ptr = Arc::new(AtomicUsize::new(self.max_concurrency.load(Ordering::Acquire)));
        // Keep dispatcher reading the same shared AtomicUsize? Let's pass a clone of max_concurrency?
        // Better: move scheduling check into `try_dispatch_next(&self)` called on submit, finish, and set_max_concurrency!
        drop(shared);
        drop(max_conc_ptr);
    }

    pub fn set_max_concurrency(&self, n: usize) {
        self.max_concurrency.store(n.max(1), Ordering::Release);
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
            let mut state = lock.lock().expect("scheduler lock");
            state.snapshots.insert(job_id.clone(), JobSnapshot::from(&queued_event));
            state.controls.insert(job_id.clone(), Arc::clone(&control));
            state.queue.push_back(PendingJob {
                job_id: job_id.clone(),
                kind,
                title,
                control,
                sink: Arc::clone(&sink),
                task: Box::new(work),
            });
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
            let mut state = lock.lock().expect("scheduler lock");
            while state.active_count < max {
                let Some(job) = state.queue.pop_front() else {
                    break;
                };
                if job.control.cancel_flag.load(Ordering::Acquire) {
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
            let shared_inner = Arc::clone(&self.inner);
            let max_limit = self.max_concurrency.load(Ordering::Acquire);
            let _ = max_limit;
            // Spawn blocking OS worker thread for CPU/IO intensive archive work
            let manager_inner = Arc::clone(&self.inner);
            let max_conc = self.max_concurrency.load(Ordering::Acquire);
            std::thread::spawn(move || {
                let now = Instant::now();
                let state_inner = Arc::clone(&shared_inner);
                let state_updater: Arc<dyn Fn(&JobProgressEvent) + Send + Sync> =
                    Arc::new(move |ev: &JobProgressEvent| {
                        let (lock, _) = &*state_inner;
                        let mut guard = lock.lock().expect("scheduler lock");
                        guard.snapshots.insert(ev.job_id.clone(), JobSnapshot::from(ev));
                    });

                let ctx = JobContext {
                    job_id: job.job_id.clone(),
                    kind: job.kind,
                    title: job.title.clone(),
                    control: job.control,
                    start_time: now,
                    last_emit: Mutex::new(now.checked_sub(PROGRESS_INTERVAL).unwrap_or(now)),
                    sink: job.sink,
                    state_updater: Some(state_updater),
                };

                match (job.task)(&ctx) {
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

                // Decrement active count and dispatch next queued job if any
                let next_job = {
                    let (lock, cv) = &*manager_inner;
                    let mut state = lock.lock().expect("scheduler lock");
                    state.active_count = state.active_count.saturating_sub(1);
                    cv.notify_all();
                    if state.active_count < max_conc {
                        state.queue.pop_front()
                    } else {
                        None
                    }
                };
                if let Some(next) = next_job {
                    Self::run_chained(manager_inner, next, max_conc);
                }
            });
        }
    }

    fn run_chained(
        manager_inner: Arc<(Mutex<SchedulerInner>, Condvar)>,
        mut current: PendingJob,
        max_conc: usize,
    ) {
        loop {
            if current.control.cancel_flag.load(Ordering::Acquire) {
                let ev = JobProgressEvent {
                    job_id: current.job_id.clone(),
                    kind: current.kind,
                    title: current.title.clone(),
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
                {
                    let (lock, _) = &*manager_inner;
                    let mut state = lock.lock().expect("scheduler lock");
                    state.snapshots.insert(current.job_id.clone(), JobSnapshot::from(&ev));
                }
                (current.sink)(ev);
                let next_opt = {
                    let (lock, _) = &*manager_inner;
                    let mut state = lock.lock().expect("scheduler lock");
                    state.queue.pop_front()
                };
                match next_opt {
                    Some(n) => {
                        current = n;
                        continue;
                    }
                    None => return,
                }
            }

            {
                let (lock, _) = &*manager_inner;
                let mut state = lock.lock().expect("scheduler lock");
                state.active_count += 1;
                if let Some(snap) = state.snapshots.get_mut(&current.job_id) {
                    snap.status = JobStatus::Running;
                }
            }

            let now = Instant::now();
            let state_inner = Arc::clone(&manager_inner);
            let state_updater: Arc<dyn Fn(&JobProgressEvent) + Send + Sync> =
                Arc::new(move |ev: &JobProgressEvent| {
                    let (lock, _) = &*state_inner;
                    let mut guard = lock.lock().expect("scheduler lock");
                    guard.snapshots.insert(ev.job_id.clone(), JobSnapshot::from(ev));
                });

            let ctx = JobContext {
                job_id: current.job_id.clone(),
                kind: current.kind,
                title: current.title.clone(),
                control: current.control,
                start_time: now,
                last_emit: Mutex::new(now.checked_sub(PROGRESS_INTERVAL).unwrap_or(now)),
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
                let mut state = lock.lock().expect("scheduler lock");
                state.active_count = state.active_count.saturating_sub(1);
                cv.notify_all();
                if state.active_count < max_conc {
                    state.queue.pop_front()
                } else {
                    None
                }
            };

            match next_opt {
                Some(n) => current = n,
                None => return,
            }
        }
    }

    pub fn pause_job(&self, job_id: &str) -> Result<(), ArchiveError> {
        let (lock, _) = &*self.inner;
        let mut state = lock.lock().expect("scheduler lock");
        let ctrl = state
            .controls
            .get(job_id)
            .ok_or_else(|| ArchiveError::JobNotFound(job_id.to_string()))?
            .clone();
        {
            let mut paused = ctrl.pause_lock.lock().expect("pause mutex");
            *paused = true;
        }
        if let Some(snap) = state.snapshots.get_mut(job_id) {
            if snap.status == JobStatus::Running {
                snap.status = JobStatus::Paused;
            }
        }
        Ok(())
    }

    pub fn resume_job(&self, job_id: &str) -> Result<(), ArchiveError> {
        let (lock, _) = &*self.inner;
        let mut state = lock.lock().expect("scheduler lock");
        let ctrl = state
            .controls
            .get(job_id)
            .ok_or_else(|| ArchiveError::JobNotFound(job_id.to_string()))?
            .clone();
        {
            let mut paused = ctrl.pause_lock.lock().expect("pause mutex");
            *paused = false;
            ctrl.pause_cv.notify_all();
        }
        if let Some(snap) = state.snapshots.get_mut(job_id) {
            if snap.status == JobStatus::Paused {
                snap.status = JobStatus::Running;
            }
        }
        Ok(())
    }

    pub fn cancel_job(&self, job_id: &str) -> Result<(), ArchiveError> {
        let (lock, _) = &*self.inner;
        let state = lock.lock().expect("scheduler lock");
        let ctrl = state
            .controls
            .get(job_id)
            .ok_or_else(|| ArchiveError::JobNotFound(job_id.to_string()))?
            .clone();
        ctrl.cancel_flag.store(true, Ordering::Release);
        {
            let mut paused = ctrl.pause_lock.lock().expect("pause mutex");
            *paused = false;
            ctrl.pause_cv.notify_all();
        }
        Ok(())
    }

    pub fn list_jobs(&self) -> Vec<JobSnapshot> {
        let (lock, _) = &*self.inner;
        let state = lock.lock().expect("scheduler lock");
        state.snapshots.values().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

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
            Arc::new(move |e| ev1.lock().unwrap().push(e)),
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
            Arc::new(move |e| ev2.lock().unwrap().push(e)),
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
