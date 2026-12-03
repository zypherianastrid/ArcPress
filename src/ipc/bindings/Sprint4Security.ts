export type Ed25519KeyPairResult = {
  publicKeyHex: string;
  secretKeyHex: string;
};

export type Ed25519SignResult = {
  signaturePath: string;
  publicKeyHex: string;
  signatureHex: string;
  blake3: string;
};

export type Ed25519VerifyResult = {
  valid: boolean;
  publicKeyHex: string;
  blake3: string;
  message: string;
};

export type BackupRunResult = {
  outputPath: string;
  entriesWritten: number;
  prunedCount: number;
};

export type UpdateVerifyResult = {
  valid: boolean;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  message: string;
};
