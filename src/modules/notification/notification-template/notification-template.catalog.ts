/**
 * Static catalog of the app "sections" (modules) and the fields admins can
 * attach notification templates to. The frontend uses it to render the
 * Module -> Field picker, and the workflow builder uses it (together with the
 * saved availability rows) to populate reminder template dropdowns.
 *
 * Keep in sync with NOTIFICATION_AVAILABILITY_FIELDS_BY_TARGET in
 * workflow.service.ts.
 */
export type NotificationCatalogField = {
  field: string;
  label: string;
  section: string;
};

export type NotificationCatalogModule = {
  module: string;
  label: string;
  fields: NotificationCatalogField[];
};

export const NOTIFICATION_FIELD_CATALOG: NotificationCatalogModule[] = [
  {
    module: 'VISIT',
    label: 'Shift / Time Entry',
    fields: [
      { field: 'notes', label: 'Notes', section: 'Completed Shifts' },
      { field: 'attestation', label: 'Attestation', section: 'Checklist' },
      { field: 'clientPresent', label: 'Client Present', section: 'Checklist' },
      { field: 'followUp', label: 'Follow Up', section: 'Checklist' },
      {
        field: 'medicationReviewed',
        label: 'Medication Reviewed',
        section: 'Checklist',
      },
      { field: 'safetyCheck', label: 'Safety Check', section: 'Checklist' },
    ],
  },
  {
    module: 'USER',
    label: 'DSP',
    fields: [
      {
        field: 'assignedClientId',
        label: 'Assigned Client',
        section: 'Assignments',
      },
      { field: 'tagId', label: 'Tag', section: 'Tags' },
    ],
  },
  {
    module: 'PATIENT',
    label: 'Client',
    fields: [
      { field: 'notes', label: 'Notes', section: 'Profile' },
      { field: 'carePlanLabels', label: 'Care Plan', section: 'Care Plan' },
      { field: 'evvException', label: 'EVV Exception', section: 'Profile' },
      { field: 'phone', label: 'Phone', section: 'Contact' },
      { field: 'address', label: 'Address', section: 'Contact' },
      { field: 'assignedDspId', label: 'Assigned DSP', section: 'Assignments' },
      {
        field: 'assignedCareCoordinatorId',
        label: 'Assigned Care Coordinator',
        section: 'Assignments',
      },
      { field: 'tagId', label: 'Tag', section: 'Tags' },
    ],
  },
  {
    module: 'CARE_COORDINATOR',
    label: 'Care Coordinator',
    fields: [
      { field: 'phone', label: 'Phone', section: 'Contact' },
      {
        field: 'assignedClientId',
        label: 'Assigned Client',
        section: 'Assignments',
      },
      { field: 'tagId', label: 'Tag', section: 'Tags' },
    ],
  },
  {
    module: 'GROUP',
    label: 'Group',
    fields: [{ field: 'status', label: 'Status', section: 'General' }],
  },
];
