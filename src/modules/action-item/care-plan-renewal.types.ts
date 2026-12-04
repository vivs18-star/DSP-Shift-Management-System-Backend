export interface StaleCarePlanRenewalRow {
  templateId: string;
  templateVersionId: string;
  templateName: string;
  versionNumber: number;
  versionCreatedAt: Date;
  applicableClientCount: number;
}
