/** Primary related record for a row in `files` (UI: Client = PATIENT). */
export enum FileRelatedEntityType {
  CARE_COORDINATOR = 'CARE_COORDINATOR',
  DSP = 'DSP',
  PATIENT = 'PATIENT',
  USER = 'USER',
  FORM_SUBMISSION = 'FORM_SUBMISSION',
  SYSTEM = 'SYSTEM',
  /** Clocked shift (`visits.id`). Visit photos in `visits.file_paths` are not this type. */
  SHIFT = 'SHIFT',
  /** Training Hub catalog item (`training_contents.id`). */
  TRAINING_CONTENT = 'TRAINING_CONTENT',
}
