export type Locale = 'id' | 'en';

export interface TranslationDict {
  app: {
    name: string;
    subtitleCreate: string;
    subtitleExtract: string;
    subtitleBrowse: string;
    subtitleQueue: string;
    subtitleHistory: string;
    subtitleSettings: string;
    subtitleTools: string;
    subtitleShowcase: string;
  };
  titlebar: {
    searchPlaceholder: string;
    searchShortcut: string;
    openCommandPalette: string;
    minimize: string;
    maximize: string;
    restore: string;
    close: string;
  };
  nav: {
    landmarkLabel: string;
    create: string;
    extract: string;
    browse: string;
    queue: string;
    history: string;
    settings: string;
  };
  statusbar: {
    ready: string;
    threads: string;
    stageHint: string;
    activeJobs: string;
  };
  create: {
    title: string;
    subtitle: string;
    dropLabel: string;
    dropHint: string;
    pickFiles: string;
    pickFolder: string;
    emptyTitle: string;
    emptyDesc: string;
    settingsTitle: string;
    formatLabel: string;
    presetLabel: string;
    levelLabel: string;
    methodLabel: string;
    passwordLabel: string;
    encryptNamesLabel: string;
    solidLabel: string;
    deleteOriginalsLabel: string;
    splitLabel: string;
    advancedToggle: string;
    includeLabel: string;
    excludeLabel: string;
    ignoreHiddenLabel: string;
    threadsLabel: string;
    saveToLabel: string;
    startButton: string;
    estimating: string;
    fromTotal: string;
    savings: string;
    doneTitle: string;
    openFolder: string;
    copyPath: string;
    createAnother: string;
    confirmDeleteTitle: string;
    confirmDeleteDesc: string;
    confirmDeleteAction: string;
    cancel: string;
    noFilesError: string;
  };
  extract: {
    title: string;
    subtitle: string;
    dropLabel: string;
    pickArchive: string;
    emptyTitle: string;
    emptyDesc: string;
    modeLabel: string;
    modeArchiveFolder: string;
    modeHere: string;
    modeSmart: string;
    modeCustom: string;
    destinationLabel: string;
    advancedToggle: string;
    conflictLabel: string;
    conflictAsk: string;
    conflictOverwrite: string;
    conflictSkip: string;
    conflictRename: string;
    preserveTimestamps: string;
    eliminateDupRoot: string;
    preserveZoneId: string;
    openFolderAfterExtract: string;
    executableWarningTitle: string;
    executableWarningDesc: string;
    executableBadge: string;
    startButton: string;
    doneTitle: string;
    openFolder: string;
    copyPath: string;
    extractAnother: string;
    entriesCount: string;
  };
  browse: {
    title: string;
    subtitle: string;
    dropLabel: string;
    pickArchive: string;
    emptyTitle: string;
    emptyDesc: string;
    addBtn: string;
    testBtn: string;
    extractSelectedBtn: string;
    searchPlaceholder: string;
    viewTable: string;
    viewTree: string;
    detailTitle: string;
    previewPlaceholder: string;
    previewUnavailable: string;
    metaOriginal: string;
    metaCompressed: string;
    metaMethod: string;
    metaCrc: string;
    metaEncrypted: string;
    yes: string;
    no: string;
    renameTitle: string;
    renameLabel: string;
    deleteTitle: string;
    deleteDesc: string;
  };
  shell: {
    stage1BannerTitle: string;
    stage1BannerDesc: string;
    themeLabel: string;
    densityLabel: string;
    motionLabel: string;
    langLabel: string;
  };
  settings: {
    title: string;
    subtitle: string;
    appearanceTitle: string;
    accentLabel: string;
    reducedMotionToggle: string;
    defaultsTitle: string;
    defaultExtractDirLabel: string;
    defaultExtractDirPlaceholder: string;
    defaultPresetLabel: string;
    defaultThreadsLabel: string;
    defaultConflictLabel: string;
    safetyTitle: string;
    confirmDeleteOriginalLabel: string;
    confirmClearHistoryLabel: string;
    systemTitle: string;
    explorerMenuLabel: string;
    explorerMenuDesc: string;
    fileAssocLabel: string;
    fileAssocDesc: string;
    resetTitle: string;
    resetButton: string;
    resetConfirmTitle: string;
    resetConfirmDesc: string;
    resetConfirmAction: string;
    resetDoneToast: string;
    openShowcase: string;
    smartExtractLabel: string;
    eliminateDupRootLabel: string;
    preserveZoneIdLabel: string;
    openFolderAfterExtractLabel: string;
  };
  queue: {
    title: string;
    subtitle: string;
    emptyTitle: string;
    emptyDesc: string;
    toolsBtn: string;
    clearDoneBtn: string;
    seedDemoBtn: string;
  };
  history: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    clearBtn: string;
    emptyTitle: string;
    emptyDesc: string;
    browseAction: string;
  };
  tools: {
    title: string;
    subtitle: string;
    backToQueue: string;
    checksumTab: string;
    testTab: string;
    convertTab: string;
    mergeTab: string;
    benchmarkTab: string;
    saveSha256Btn: string;
  };
}

const id: TranslationDict = {
  app: {
    name: 'ArchivePeak',
    subtitleCreate: 'Arsip baru',
    subtitleExtract: 'Ekstrak arsip',
    subtitleBrowse: 'Jelajah arsip',
    subtitleQueue: 'Pekerjaan',
    subtitleHistory: 'Riwayat',
    subtitleSettings: 'Pengaturan',
    subtitleTools: 'Alat Tambahan',
    subtitleShowcase: 'Showcase UI',
  },
  titlebar: {
    searchPlaceholder: 'Cari perintah',
    searchShortcut: 'Ctrl K',
    openCommandPalette: 'Buka palet perintah (Ctrl+K)',
    minimize: 'Perkecil jendela',
    maximize: 'Perbesar jendela',
    restore: 'Kembalikan ukuran jendela',
    close: 'Tutup aplikasi',
  },
  nav: {
    landmarkLabel: 'Navigasi utama',
    create: 'Buat arsip',
    extract: 'Ekstrak',
    browse: 'Jelajah',
    queue: 'Antrian',
    history: 'Riwayat',
    settings: 'Pengaturan',
  },
  statusbar: {
    ready: 'Siap',
    threads: 'thread',
    stageHint: 'Windows x64',
    activeJobs: 'pekerjaan aktif',
  },
  create: {
    title: 'Buat arsip',
    subtitle: 'Tambahkan file, pilih format, lalu kompres.',
    dropLabel: 'Seret file atau folder ke sini',
    dropHint: 'atau',
    pickFiles: 'Pilih file',
    pickFolder: 'Tambah folder',
    emptyTitle: 'Belum ada file dipilih',
    emptyDesc: 'Seret file atau folder ke area ini, atau klik Pilih file untuk mulai mengompres.',
    settingsTitle: 'Pengaturan',
    formatLabel: 'Format',
    presetLabel: 'Preset',
    levelLabel: 'Level kompresi',
    methodLabel: 'Metode',
    passwordLabel: 'Password (AES-256)',
    encryptNamesLabel: 'Enkripsi nama file',
    solidLabel: 'Solid archive',
    deleteOriginalsLabel: 'Hapus file asli setelah selesai',
    splitLabel: 'Split volume',
    advancedToggle: 'Lanjutan',
    includeLabel: 'Pola sertakan (Include glob)',
    excludeLabel: 'Pola kecualikan (Exclude glob)',
    ignoreHiddenLabel: 'Abaikan file tersembunyi/sistem',
    threadsLabel: 'Jumlah thread (0 = otomatis)',
    saveToLabel: 'Simpan ke',
    startButton: 'Mulai kompres',
    estimating: 'Menghitung estimasi…',
    fromTotal: 'dari',
    savings: 'hemat',
    doneTitle: 'Arsip berhasil dibuat',
    openFolder: 'Buka folder',
    copyPath: 'Salin path',
    createAnother: 'Buat lagi',
    confirmDeleteTitle: 'Konfirmasi hapus file asli',
    confirmDeleteDesc:
      'Semua file sumber asli akan dihapus permanen setelah arsip selesai dan terverifikasi. Yakin ingin melanjutkan?',
    confirmDeleteAction: 'Ya, kompres & hapus asli',
    cancel: 'Batal',
    noFilesError: 'Pilih minimal satu file atau folder terlebih dahulu.',
  },
  extract: {
    title: 'Ekstrak',
    subtitle: 'Pilih arsip, atur tujuan bila perlu, lalu ekstrak.',
    dropLabel: 'Seret file arsip ke sini',
    pickArchive: 'Pilih arsip',
    emptyTitle: 'Pilih arsip untuk diekstrak',
    emptyDesc: 'Seret file .zip, .tar.*, .gz, .zst, atau .lz4 ke sini — folder tujuan akan diisi otomatis.',
    modeLabel: 'Tujuan ekstrak',
    modeArchiveFolder: 'Ke folder arsip',
    modeHere: 'Ekstrak di sini',
    modeSmart: 'Ekstrak Cerdas (Smart)',
    modeCustom: 'Pilih folder…',
    destinationLabel: 'Folder tujuan',
    advancedToggle: 'Lanjutan',
    conflictLabel: 'Jika file sudah ada',
    conflictAsk: 'Tanya',
    conflictOverwrite: 'Timpa',
    conflictSkip: 'Lewati',
    conflictRename: 'Ganti nama',
    preserveTimestamps: 'Pertahankan tanggal & waktu asli',
    eliminateDupRoot: 'Hapus folder root ganda (ElimDup)',
    preserveZoneId: 'Terapkan Zone.Identifier (Mark-of-the-Web)',
    openFolderAfterExtract: 'Buka folder tujuan setelah selesai',
    executableWarningTitle: 'Arsip berisi program atau skrip eksekusi',
    executableWarningDesc:
      'File .exe/.bat/.ps1 di dalam arsip akan ditandai Mark-of-the-Web (Zone.Identifier) bila berasal dari internet. Pastikan Anda mempercayai sumber arsip sebelum menjalankannya.',
    executableBadge: 'Eksekusi',
    startButton: 'Ekstrak sekarang',
    doneTitle: 'Ekstrak selesai',
    openFolder: 'Buka folder',
    copyPath: 'Salin path',
    extractAnother: 'Ekstrak lagi',
    entriesCount: 'item di dalam arsip',
  },
  browse: {
    title: 'Jelajah arsip',
    subtitle: 'Lihat isi arsip, pratinjau berkas, atau ubah entri tanpa mengekstrak seluruhnya.',
    dropLabel: 'Seret arsip ke sini untuk menjelajah isinya',
    pickArchive: 'Pilih arsip',
    emptyTitle: 'Belum ada arsip dibuka',
    emptyDesc: 'Seret file ZIP atau TAR.* ke sini untuk melihat isi, pratinjau cepat, dan mengedit entri.',
    addBtn: 'Tambah',
    testBtn: 'Uji integritas',
    extractSelectedBtn: 'Ekstrak terpilih',
    searchPlaceholder: 'Cari di dalam arsip',
    viewTable: 'Tabel',
    viewTree: 'Pohon',
    detailTitle: 'Detail & Pratinjau',
    previewPlaceholder: 'Pilih berkas untuk melihat pratinjau',
    previewUnavailable: 'Pratinjau tidak tersedia untuk berkas biner ini.',
    metaOriginal: 'Ukuran asli',
    metaCompressed: 'Terkompresi',
    metaMethod: 'Metode',
    metaCrc: 'CRC32',
    metaEncrypted: 'Terenkripsi',
    yes: 'Ya',
    no: 'Tidak',
    renameTitle: 'Ganti nama entri',
    renameLabel: 'Path atau nama baru',
    deleteTitle: 'Hapus entri dari arsip?',
    deleteDesc: 'Entri terpilih akan dihapus secara permanen dari arsip.',
  },
  shell: {
    stage1BannerTitle: 'Fondasi ArchivePeak siap',
    stage1BannerDesc:
      'Struktur proyek Tauri v2, design tokens, motion tokens, dan custom titlebar sudah aktif.',
    themeLabel: 'Tema',
    densityLabel: 'Kerapatan',
    motionLabel: 'Animasi',
    langLabel: 'Bahasa',
  },
  settings: {
    title: 'Pengaturan',
    subtitle: 'Sesuaikan tampilan, default kompresi & ekstrak, konfirmasi, dan integrasi Windows.',
    appearanceTitle: 'Tampilan & Aksesibilitas',
    accentLabel: 'Warna aksen',
    reducedMotionToggle: 'Kurangi animasi (aksesibilitas)',
    defaultsTitle: 'Default Kompresi & Ekstrak',
    defaultExtractDirLabel: 'Folder tujuan ekstrak default',
    defaultExtractDirPlaceholder: 'Otomatis di sebelah file arsip (kosongkan untuk default)',
    defaultPresetLabel: 'Preset kompresi default',
    defaultThreadsLabel: 'Jumlah thread default (0 = otomatis)',
    defaultConflictLabel: 'Kebijakan konflik ekstrak default',
    safetyTitle: 'Perilaku Konfirmasi',
    confirmDeleteOriginalLabel: 'Konfirmasi ganda sebelum menghapus file asli',
    confirmClearHistoryLabel: 'Konfirmasi sebelum membersihkan riwayat',
    systemTitle: 'Integrasi Sistem & Explorer',
    explorerMenuLabel: 'Menu klik kanan Windows Explorer',
    explorerMenuDesc: 'Tambahkan pintasan Buka & Kompres ArchivePeak pada menu konteks Explorer (HKCU).',
    fileAssocLabel: 'Asosiasi format arsip (.zip, .7z, .rar, .iso, .tar.*)',
    fileAssocDesc: 'Daftarkan ArchivePeak pada Open With / aplikasi arsip Windows untuk ekstensi arsip.',
    resetTitle: 'Pemulihan Pengaturan',
    resetButton: 'Reset ke default',
    resetConfirmTitle: 'Reset semua pengaturan ke default?',
    resetConfirmDesc:
      'Tema, aksen, kerapatan, bahasa, dan default kompresi/ekstrak akan dikembalikan ke bawaan pabrik.',
    resetConfirmAction: 'Ya, reset pengaturan',
    resetDoneToast: 'Semua pengaturan telah dikembalikan ke default.',
    openShowcase: 'Showcase UI',
    smartExtractLabel: 'Smart Extraction default (otomatis hindari folder ganda)',
    eliminateDupRootLabel: 'Eliminasi folder root ganda saat ekstrak (ElimDup)',
    preserveZoneIdLabel: 'Propagasi keamanan Zone.Identifier (Mark-of-the-Web)',
    openFolderAfterExtractLabel: 'Buka folder hasil ekstrak di Explorer secara otomatis',
  },
  queue: {
    title: 'Antrian',
    subtitle: 'Kelola semua pekerjaan kompresi, ekstrak, uji, dan konversi.',
    emptyTitle: 'Antrian pekerjaan kosong',
    emptyDesc: 'Mulai kompresi, ekstrak, atau konversi arsip untuk memantau progres secara real-time di sini.',
    toolsBtn: 'Alat tambahan',
    clearDoneBtn: 'Bersihkan selesai',
    seedDemoBtn: 'Muat contoh antrian',
  },
  history: {
    title: 'Riwayat',
    subtitle: 'Catatan pekerjaan yang tersimpan lokal di perangkat ini.',
    searchPlaceholder: 'Cari riwayat arsip…',
    clearBtn: 'Bersihkan riwayat',
    emptyTitle: 'Belum ada riwayat pekerjaan',
    emptyDesc: 'Setiap operasi kompresi, ekstrak, uji integritas, atau konversi yang selesai akan tercatat otomatis di sini.',
    browseAction: 'Jelajah',
  },
  tools: {
    title: 'Alat Tambahan',
    subtitle: 'Hitung Hasher (CRC32/64, MD5, SHA-1/256/512, BLAKE3), uji integritas, konversi, gabung, dan benchmark.',
    backToQueue: 'Lihat Antrian',
    checksumTab: 'Checksum & Hasher',
    testTab: 'Uji Integritas',
    convertTab: 'Konversi',
    mergeTab: 'Gabung Arsip',
    benchmarkTab: 'Benchmark',
    saveSha256Btn: 'Simpan .sha256',
  },
};

const en: TranslationDict = {
  app: {
    name: 'ArchivePeak',
    subtitleCreate: 'New archive',
    subtitleExtract: 'Extract archive',
    subtitleBrowse: 'Browse archive',
    subtitleQueue: 'Jobs',
    subtitleHistory: 'History',
    subtitleSettings: 'Settings',
    subtitleTools: 'Tools',
    subtitleShowcase: 'UI Showcase',
  },
  titlebar: {
    searchPlaceholder: 'Search commands',
    searchShortcut: 'Ctrl K',
    openCommandPalette: 'Open command palette (Ctrl+K)',
    minimize: 'Minimize window',
    maximize: 'Maximize window',
    restore: 'Restore window',
    close: 'Close application',
  },
  nav: {
    landmarkLabel: 'Primary navigation',
    create: 'Create archive',
    extract: 'Extract',
    browse: 'Browse',
    queue: 'Queue',
    history: 'History',
    settings: 'Settings',
  },
  statusbar: {
    ready: 'Ready',
    threads: 'threads',
    stageHint: 'Windows x64',
    activeJobs: 'active jobs',
  },
  create: {
    title: 'Create archive',
    subtitle: 'Add files, pick a format, then compress.',
    dropLabel: 'Drop files or folders here',
    dropHint: 'or',
    pickFiles: 'Choose files',
    pickFolder: 'Add folder',
    emptyTitle: 'No files selected yet',
    emptyDesc: 'Drag files or folders here, or click Choose files to get started.',
    settingsTitle: 'Settings',
    formatLabel: 'Format',
    presetLabel: 'Preset',
    levelLabel: 'Compression level',
    methodLabel: 'Method',
    passwordLabel: 'Password (AES-256)',
    encryptNamesLabel: 'Encrypt file names',
    solidLabel: 'Solid archive',
    deleteOriginalsLabel: 'Delete original files when done',
    splitLabel: 'Split volume',
    advancedToggle: 'Advanced',
    includeLabel: 'Include patterns (glob)',
    excludeLabel: 'Exclude patterns (glob)',
    ignoreHiddenLabel: 'Ignore hidden/system files',
    threadsLabel: 'Threads (0 = auto)',
    saveToLabel: 'Save to',
    startButton: 'Start compression',
    estimating: 'Estimating size…',
    fromTotal: 'of',
    savings: 'saved',
    doneTitle: 'Archive created successfully',
    openFolder: 'Open folder',
    copyPath: 'Copy path',
    createAnother: 'Create another',
    confirmDeleteTitle: 'Confirm deleting original files',
    confirmDeleteDesc:
      'All original source files will be permanently deleted after compression succeeds. Continue?',
    confirmDeleteAction: 'Yes, compress & delete originals',
    cancel: 'Cancel',
    noFilesError: 'Please add at least one file or folder first.',
  },
  extract: {
    title: 'Extract',
    subtitle: 'Select an archive, adjust destination if needed, then extract.',
    dropLabel: 'Drop an archive file here',
    pickArchive: 'Choose archive',
    emptyTitle: 'Select an archive to extract',
    emptyDesc: 'Drop a .zip, .tar.*, .gz, .zst, or .lz4 file here — destination fills automatically.',
    modeLabel: 'Extract destination',
    modeArchiveFolder: 'Into archive folder',
    modeHere: 'Extract here',
    modeSmart: 'Extract Here (Smart)',
    modeCustom: 'Choose folder…',
    destinationLabel: 'Destination folder',
    advancedToggle: 'Advanced',
    conflictLabel: 'When file exists',
    conflictAsk: 'Ask',
    conflictOverwrite: 'Overwrite',
    conflictSkip: 'Skip',
    conflictRename: 'Rename',
    preserveTimestamps: 'Preserve original timestamps',
    eliminateDupRoot: 'Eliminate duplicate root folder (ElimDup)',
    preserveZoneId: 'Propagate Zone.Identifier (Mark-of-the-Web)',
    openFolderAfterExtract: 'Open destination folder when finished',
    executableWarningTitle: 'Archive contains executable programs or scripts',
    executableWarningDesc:
      'Executable files (.exe/.bat/.ps1) retain Mark-of-the-Web (Zone.Identifier) protection when extracted. Only run programs from sources you trust.',
    executableBadge: 'Executable',
    startButton: 'Extract now',
    doneTitle: 'Extraction complete',
    openFolder: 'Open folder',
    copyPath: 'Copy path',
    extractAnother: 'Extract another',
    entriesCount: 'entries in archive',
  },
  browse: {
    title: 'Browse archive',
    subtitle: 'Inspect archive contents, preview files, or edit entries without full extraction.',
    dropLabel: 'Drop an archive here to browse its contents',
    pickArchive: 'Choose archive',
    emptyTitle: 'No archive opened',
    emptyDesc: 'Drag a ZIP or TAR.* archive here to inspect contents, quick-preview, and edit entries.',
    addBtn: 'Add',
    testBtn: 'Test integrity',
    extractSelectedBtn: 'Extract selected',
    searchPlaceholder: 'Search inside archive',
    viewTable: 'Table',
    viewTree: 'Tree',
    detailTitle: 'Details & Preview',
    previewPlaceholder: 'Select a file to preview',
    previewUnavailable: 'Preview is not available for this binary file.',
    metaOriginal: 'Original size',
    metaCompressed: 'Compressed',
    metaMethod: 'Method',
    metaCrc: 'CRC32',
    metaEncrypted: 'Encrypted',
    yes: 'Yes',
    no: 'No',
    renameTitle: 'Rename entry',
    renameLabel: 'New name or path',
    deleteTitle: 'Delete entry from archive?',
    deleteDesc: 'The selected entry will be permanently removed from the archive.',
  },
  shell: {
    stage1BannerTitle: 'ArchivePeak foundation ready',
    stage1BannerDesc:
      'Tauri v2 project structure, design tokens, motion tokens, and custom titlebar are active.',
    themeLabel: 'Theme',
    densityLabel: 'Density',
    motionLabel: 'Motion',
    langLabel: 'Language',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Customize appearance, compression & extraction defaults, confirmations, and Windows integration.',
    appearanceTitle: 'Appearance & Accessibility',
    accentLabel: 'Accent color',
    reducedMotionToggle: 'Reduce animations (accessibility)',
    defaultsTitle: 'Compression & Extraction Defaults',
    defaultExtractDirLabel: 'Default extract folder',
    defaultExtractDirPlaceholder: 'Automatically next to archive (leave blank for auto)',
    defaultPresetLabel: 'Default compression preset',
    defaultThreadsLabel: 'Default worker threads (0 = auto)',
    defaultConflictLabel: 'Default file conflict policy',
    safetyTitle: 'Confirmation Behavior',
    confirmDeleteOriginalLabel: 'Double confirm before deleting original files',
    confirmClearHistoryLabel: 'Confirm before clearing job history',
    systemTitle: 'System & Explorer Integration',
    explorerMenuLabel: 'Windows Explorer right-click menu',
    explorerMenuDesc: 'Add Open & Compress ArchivePeak actions to Explorer context menus (HKCU, no admin required).',
    fileAssocLabel: 'Archive file associations (.zip, .7z, .rar, .iso, .tar.*)',
    fileAssocDesc: 'Register ArchivePeak for supported archive formats via HKCU OpenWithProgids.',
    resetTitle: 'Reset Preferences',
    resetButton: 'Reset to defaults',
    resetConfirmTitle: 'Reset all settings to defaults?',
    resetConfirmDesc:
      'Theme, accent color, density, language, and compression/extract defaults will revert to factory settings.',
    resetConfirmAction: 'Yes, reset settings',
    resetDoneToast: 'All settings restored to factory defaults.',
    openShowcase: 'UI Showcase',
    smartExtractLabel: 'Smart Extraction by default (avoid messy loose files / double folders)',
    eliminateDupRootLabel: 'Eliminate duplicate root folder on extract (ElimDup)',
    preserveZoneIdLabel: 'Propagate Zone.Identifier security stream (Mark-of-the-Web)',
    openFolderAfterExtractLabel: 'Open output folder in Explorer automatically after extract',
  },
  queue: {
    title: 'Queue',
    subtitle: 'Manage active compression, extraction, test, and conversion jobs.',
    emptyTitle: 'Job queue is empty',
    emptyDesc: 'Start compressing, extracting, or converting an archive to monitor real-time progress here.',
    toolsBtn: 'Tools',
    clearDoneBtn: 'Clear completed',
    seedDemoBtn: 'Load sample queue',
  },
  history: {
    title: 'History',
    subtitle: 'Locally stored job logs on this device.',
    searchPlaceholder: 'Search archive history…',
    clearBtn: 'Clear history',
    emptyTitle: 'No job history yet',
    emptyDesc: 'Completed compression, extraction, integrity test, or conversion jobs appear here automatically.',
    browseAction: 'Browse',
  },
  tools: {
    title: 'Additional Tools',
    subtitle: 'Compute Hasher (CRC32/64, MD5, SHA-1/256/512, BLAKE3), integrity test, convert, merge, and benchmark.',
    backToQueue: 'View Queue',
    checksumTab: 'Checksum & Hasher',
    testTab: 'Integrity Test',
    convertTab: 'Convert',
    mergeTab: 'Merge Archives',
    benchmarkTab: 'Benchmark',
    saveSha256Btn: 'Save .sha256',
  },
};

export const translations: Record<Locale, TranslationDict> = { id, en };

export function useT(locale: Locale): TranslationDict {
  return translations[locale];
}
