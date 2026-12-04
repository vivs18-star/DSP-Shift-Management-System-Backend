/** Query string for GET /files */
export type ListFilesQueryDto = {
  page?: number;
  limit?: number;
  search?: string;
  sortColumn?: string;
  sortOrder?: string;
  /** Exact match except `Other`: matches NULL/empty/unspecified rows (upload default) too. */
  documentType?: string;
  /** Filter: related entity is this patient (client). */
  relatedPatientId?: string;
  relatedDspId?: string;
  relatedCareCoordinatorId?: string;
  uploadedByUserId?: string;
  uploadDateFrom?: string;
  uploadDateTo?: string;
  /** Exact related-record type (`PATIENT`, `DSP`, `SYSTEM`, …). */
  relatedEntityType?: string;
  /** Exact related-record id. Use with `relatedEntityType` when opening a bucket. */
  relatedEntityId?: string;
  /**
   * SYSTEM buckets only. Empty string matches files whose first tag is blank
   * (shown as Organization).
   */
  systemRecordName?: string;
};
