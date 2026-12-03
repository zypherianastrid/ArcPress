import type { ErrorCode, ErrorPayload } from '@/ipc/archive';
import type { Locale } from './strings';

export interface LocalizedErrorMessage {
  title: string;
  description: string;
  suggestion: string;
}

const errorTable: Record<Locale, Record<ErrorCode, LocalizedErrorMessage>> = {
  id: {
    INVALID_PATH: {
      title: 'Lokasi atau nama file tidak valid',
      description: 'Path sumber atau tujuan kosong atau mengandung karakter yang tidak diizinkan.',
      suggestion: 'Periksa kembali folder tujuan dan pastikan semua file sumber masih tersedia.',
    },
    PATH_TRAVERSAL: {
      title: 'Keamanan: Path berbahaya diblokir',
      description: 'Arsip mencoba menulis file keluar dari folder tujuan (serangan Zip Slip).',
      suggestion: 'Jangan ekstrak arsip ini kecuali berasal dari sumber terpercaya.',
    },
    SYMLINK_BLOCKED: {
      title: 'Keamanan: Tautan simbolik tidak aman',
      description: 'Arsip berisi symlink yang mengarah ke luar folder tujuan.',
      suggestion: 'Proses dihentikan demi keamanan sistem Anda.',
    },
    ZIP_BOMB_DETECTED: {
      title: 'Batas keamanan arsip terlampaui',
      description: 'Ukuran hasil ekstrak atau rasio kompresi melebihi batas aman (potensi zip bomb).',
      suggestion: 'Jika arsip ini valid, naikkan batas keamanan di bagian Lanjutan.',
    },
    UNSUPPORTED_FORMAT: {
      title: 'Format arsip belum didukung',
      description: 'Ekstensi arsip yang dipilih belum dapat diproses oleh engine saat ini.',
      suggestion: 'Gunakan format 7z, ZIP, ISO, RAR (ekstrak/uji), TAR, TAR.GZ, TAR.BZ2, TAR.XZ, TAR.ZST, atau GZ/BZ2/XZ/ZST/LZ4.',
    },
    WRONG_PASSWORD: {
      title: 'Kata sandi salah',
      description: 'Password yang dimasukkan tidak cocok untuk membuka arsip terenkripsi ini.',
      suggestion: 'Periksa Caps Lock dan ketik ulang password dengan benar.',
    },
    INTEGRITY_FAILED: {
      title: 'Arsip rusak atau gagal verifikasi',
      description: 'Checksum CRC atau header arsip tidak sesuai dengan data aslinya.',
      suggestion: 'Unduh ulang arsip atau jalankan Uji Integritas untuk detailnya.',
    },
    CONFLICT_ABORTED: {
      title: 'File tujuan sudah ada',
      description: 'Ekstraksi dihentikan karena ditemukan file dengan nama yang sama.',
      suggestion: 'Pilih kebijakan Timpa, Lewati, atau Ganti nama di pengaturan Ekstrak.',
    },
    JOB_NOT_FOUND: {
      title: 'Pekerjaan tidak ditemukan',
      description: 'Pekerjaan sudah selesai atau dibatalkan sebelumnya.',
      suggestion: 'Periksa daftar Riwayat atau mulai pekerjaan baru.',
    },
    IO_ERROR: {
      title: 'Gagal membaca atau menulis file',
      description: 'Terjadi kesalahan akses disk, izin folder, atau ruang penyimpanan penuh.',
      suggestion: 'Pastikan ruang disk cukup dan Anda memiliki izin tulis ke folder tujuan.',
    },
    CANCELLED: {
      title: 'Operasi dibatalkan',
      description: 'Pekerjaan dihentikan oleh pengguna dan file sementara telah dibersihkan.',
      suggestion: 'Anda dapat memulai ulang proses kapan saja.',
    },
    INTERNAL_ERROR: {
      title: 'Terjadi kesalahan internal',
      description: 'Operasi tidak dapat diselesaikan karena kondisi tak terduga.',
      suggestion: 'Coba ulangi sekali lagi atau periksa file sumber.',
    },
  },
  en: {
    INVALID_PATH: {
      title: 'Invalid file or folder path',
      description: 'The source or destination path is empty or contains invalid characters.',
      suggestion: 'Verify the destination path and confirm all source files still exist.',
    },
    PATH_TRAVERSAL: {
      title: 'Security: Unsafe path blocked',
      description: 'This archive attempted to write outside the destination folder (Zip Slip).',
      suggestion: 'Do not extract this archive unless you trust its source.',
    },
    SYMLINK_BLOCKED: {
      title: 'Security: Unsafe symlink blocked',
      description: 'Archive contains a symbolic link pointing outside the target directory.',
      suggestion: 'Extraction was stopped to protect your system.',
    },
    ZIP_BOMB_DETECTED: {
      title: 'Archive safety limit exceeded',
      description: 'Decompressed size or compression ratio exceeded safety thresholds (zip bomb).',
      suggestion: 'If this archive is legitimate, adjust limits under Advanced settings.',
    },
    UNSUPPORTED_FORMAT: {
      title: 'Unsupported archive format',
      description: 'The selected archive extension is not supported by the current engine.',
      suggestion: 'Use 7z, ZIP, ISO, RAR (extract/test), TAR, TAR.GZ, TAR.BZ2, TAR.XZ, TAR.ZST, or GZ/BZ2/XZ/ZST/LZ4.',
    },
    WRONG_PASSWORD: {
      title: 'Incorrect password',
      description: 'The provided password could not decrypt this archive.',
      suggestion: 'Check Caps Lock and enter the password again.',
    },
    INTEGRITY_FAILED: {
      title: 'Archive corrupted or integrity failed',
      description: 'CRC checksum or archive structure verification failed.',
      suggestion: 'Re-download the archive or run an integrity test.',
    },
    CONFLICT_ABORTED: {
      title: 'Destination file already exists',
      description: 'Extraction stopped because a file with the same name already exists.',
      suggestion: 'Choose Overwrite, Skip, or Rename in Extract settings.',
    },
    JOB_NOT_FOUND: {
      title: 'Job not found',
      description: 'The operation may have already completed or been cancelled.',
      suggestion: 'Check History or start a new task.',
    },
    IO_ERROR: {
      title: 'File read or write failed',
      description: 'Disk access error, permission denied, or insufficient free space.',
      suggestion: 'Check available disk space and folder write permissions.',
    },
    CANCELLED: {
      title: 'Operation cancelled',
      description: 'The job was cancelled and temporary files were cleaned up.',
      suggestion: 'You can restart the operation whenever ready.',
    },
    INTERNAL_ERROR: {
      title: 'Unexpected internal error',
      description: 'The operation could not complete due to an unexpected condition.',
      suggestion: 'Retry the operation or inspect the input files.',
    },
  },
};

export function localizeError(
  error: ErrorPayload | { code?: ErrorCode; message?: string } | unknown,
  locale: Locale
): LocalizedErrorMessage {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: ErrorCode }).code;
    if (code && code in errorTable[locale]) {
      return errorTable[locale][code];
    }
  }
  const fallbackMsg =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : errorTable[locale].INTERNAL_ERROR.description;

  return {
    title: errorTable[locale].INTERNAL_ERROR.title,
    description: fallbackMsg,
    suggestion: errorTable[locale].INTERNAL_ERROR.suggestion,
  };
}
