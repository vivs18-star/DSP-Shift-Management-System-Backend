import { SHIFT_STATUS } from '@common/constants';
import { Type, Transform } from 'class-transformer';
import {
  IsString,
  IsUUID,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsDateString,
  ValidateIf,
  IsNotEmpty,
  IsIn,
} from 'class-validator';
import { ALL_SHIFT_STATUSES } from '../visit-status-transition.util';

type VisitValidationTarget = {
  status?: string;
  draft?: boolean | string;
  clientPresent?: boolean | string;
  medicationReviewed?: boolean | string;
  followUp?: boolean | string;
  safetyCheck?: boolean | string;
};

const isDraftSave = (visit: VisitValidationTarget) =>
  visit.draft === true || visit.draft === 'true';

const isCompletedVisit = (visit: VisitValidationTarget) =>
  visit.status === SHIFT_STATUS.COMPLETED;

const isClockedInVisit = (visit: VisitValidationTarget) =>
  !isDraftSave(visit) &&
  (visit.status === SHIFT_STATUS.RUNNING ||
    visit.status === SHIFT_STATUS.PENDING_CLOCKIN ||
    visit.status === SHIFT_STATUS.COMPLETED);

const isChecked = (value: boolean | string | undefined) =>
  value === true || value === 'true';

/** FormData often sends "" for unset date fields — treat as omitted. */
const emptyDateToUndefined = ({
  value,
}: {
  value: unknown;
}): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

export class CreateVisitDto {
  // Foreign Keys

  @IsOptional()
  @IsUUID()
  dspId: string;

  // Timestamps

  @ValidateIf(isClockedInVisit)
  @IsDateString()
  startedAt: Date;

  @ValidateIf(isCompletedVisit)
  @IsDateString()
  endedAt: Date;

  @ValidateIf(isCompletedVisit)
  @IsDateString()
  submittedAt?: Date;

  // Visit details
  @ValidateIf(isCompletedVisit)
  @IsString()
  address: string;

  @Transform(({ value }) => value === 'true' || value === true)
  @ValidateIf(isCompletedVisit)
  @IsBoolean()
  attestation: boolean;

  @ValidateIf(isCompletedVisit)
  @IsString()
  attestationName: string;

  @Transform(({ value }) => value === 'true' || value === true)
  @IsOptional()
  @IsBoolean()
  followUp: boolean;

  @Transform(({ value }) => value === 'true' || value === true)
  @IsOptional()
  @IsBoolean()
  clientPresent: boolean;

  @Transform(({ value }) => value === 'true' || value === true)
  @IsOptional()
  @IsBoolean()
  medicationReviewed: boolean;

  @Transform(({ value }) => value === 'true' || value === true)
  @IsOptional()
  @IsBoolean()
  medicationSupportProvided?: boolean;

  @Transform(({ value }) => value === 'true' || value === true)
  @IsOptional()
  @IsBoolean()
  safetyCheck: boolean;

  @IsString()
  clientId: string;

  @IsString()
  @IsOptional()
  patientName?: string;

  @ValidateIf(isCompletedVisit)
  @IsString()
  @IsNotEmpty()
  notes: string;

  @ValidateIf(
    (o: VisitValidationTarget) =>
      isCompletedVisit(o) && isChecked(o.clientPresent),
  )
  @IsString()
  @IsNotEmpty()
  clientPresentNote?: string;

  @ValidateIf(
    (o: VisitValidationTarget) =>
      isCompletedVisit(o) && isChecked(o.medicationReviewed),
  )
  @IsString()
  @IsNotEmpty()
  medicationReviewedNote?: string;

  @ValidateIf(
    (o: VisitValidationTarget) => isCompletedVisit(o) && isChecked(o.followUp),
  )
  @IsString()
  @IsNotEmpty()
  followUpNote?: string;

  @ValidateIf(
    (o: VisitValidationTarget) =>
      isCompletedVisit(o) && isChecked(o.safetyCheck),
  )
  @IsString()
  @IsNotEmpty()
  safetyCheckNote?: string;

  @ValidateIf(isCompletedVisit)
  @IsString()
  serviceType: string;

  // Geo
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  latitude: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  longitude: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  gpsAccuracy: number;

  // File path (after upload)
  @IsOptional()
  @IsString({ each: true })
  filePaths?: string[];

  // Paths of server images the user explicitly removed
  @IsOptional()
  @IsString({ each: true })
  filePathsToDelete?: string[];

  // Optional: temp visit ID from app
  @IsOptional()
  @IsNumber()
  tempId?: number;

  // Optional: device-generated visit UUID used to dedupe offline sync retries
  @IsOptional()
  @IsUUID()
  clientVisitId?: string;

  @ValidateIf((o: VisitValidationTarget) => !isDraftSave(o))
  @IsString()
  orgName: string;

  @IsOptional()
  @IsUUID()
  id: string;

  @IsOptional()
  @IsString()
  path?: string;

  @IsOptional()
  @IsString()
  shiftLogs?: string;

  @IsOptional()
  @IsString()
  signature?: string;

  @IsOptional()
  @Transform(emptyDateToUndefined)
  @IsDateString()
  scheduledStartAt?: string;

  @IsOptional()
  @Transform(emptyDateToUndefined)
  @IsDateString()
  scheduledEndAt?: string;

  @IsOptional()
  @IsDateString()
  dateOfService?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  draft?: boolean;

  // MED-BUG-06: only known statuses; the service further restricts which
  // transitions the edit path may make (APPROVED is never client-settable).
  @IsNotEmpty()
  @IsString()
  @IsIn(ALL_SHIFT_STATUSES)
  status: keyof typeof SHIFT_STATUS;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'string') {
      try {
        return JSON.parse(value) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return (value as Record<string, unknown> | null | undefined) ?? null;
  })
  carePlanChecklistCompletion?: Record<
    string,
    { checked: boolean; completedAt: string | null }
  > | null;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  forceSubmit?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  incidentConfirmed?: boolean;

  @IsOptional()
  @IsUUID()
  blackoutExceptionRequestId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  mileageAmount?: number;

  @IsOptional()
  @IsString()
  mileageDestinations?: string;

  @IsOptional()
  @IsString()
  mileageSupportedNeed?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  isManualTimeEntry?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  isAdminOnly?: boolean;

  @IsOptional()
  @IsString()
  adminTimeReason?: string;

  //   @UploadedFiles(
  //   new ParseFilePipe({
  //     validators: [
  //       new MaxFileSizeValidator({ maxSize: 1000 }),
  //       new FileTypeValidator({ fileType: 'image/jpeg' }),
  //     ],
  //   }),
  // ) files: Array<Express.Multer.File>
}
