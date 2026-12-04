import { Transform, Type } from 'class-transformer';
import { MAX_PATIENT_SAFE_ZONES } from '@common/constants/geofence.constants';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  IsDateString,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export enum CarePlanFrequencyKindDto {
  ONCE_PER_SHIFT = 'ONCE_PER_SHIFT',
  AT_SHIFT_START = 'AT_SHIFT_START',
  AT_SHIFT_END = 'AT_SHIFT_END',
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  EVERY_X_DAYS = 'EVERY_X_DAYS',
  EVERY_N_HOURS = 'EVERY_N_HOURS',
  N_TIMES_PER_DAY = 'N_TIMES_PER_DAY',
}

export enum CarePlanDocumentLinkTypeDto {
  RISK_PLAN = 'RISK_PLAN',
  CARE_PLAN = 'CARE_PLAN',
}

export class CarePlanDocumentRectDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  x: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  y: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  width: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  height: number;
}

export class CarePlanDocumentAnchorDto {
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page: number;

  @ValidateNested()
  @Type(() => CarePlanDocumentRectDto)
  @IsDefined()
  rect: CarePlanDocumentRectDto;
}

export class CarePlanDocumentLinkDto {
  @IsEnum(CarePlanDocumentLinkTypeDto)
  type: CarePlanDocumentLinkTypeDto;

  @IsOptional()
  @IsUUID()
  fileId?: string;

  @IsOptional()
  @IsUUID()
  formSubmissionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  formFieldId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CarePlanDocumentAnchorDto)
  anchor?: CarePlanDocumentAnchorDto;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNotes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  documentTitle?: string;
}

export class CarePlanLabelItem {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsString()
  @IsNotEmpty()
  label: string;

  @IsOptional()
  @IsBoolean()
  actionable?: boolean;

  @IsOptional()
  @IsEnum(CarePlanFrequencyKindDto)
  frequencyKind?: CarePlanFrequencyKindDto;

  @IsOptional()
  @IsNumber()
  @Min(1)
  intervalHours?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  timesPerDay?: number;

  /** Required (integer >= 1) when frequencyKind is EVERY_X_DAYS. */
  @ValidateIf(
    (o: CarePlanLabelItem) =>
      o.frequencyKind === CarePlanFrequencyKindDto.EVERY_X_DAYS ||
      o.intervalDays != null,
  )
  @IsInt()
  @Min(1)
  @Max(365)
  intervalDays?: number;

  /** Optional for WEEKLY: 0 = Sunday … 6 = Saturday. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek?: number | null;

  @IsOptional()
  @IsBoolean()
  commentRequired?: boolean;

  /** Alias of commentRequired returned by reads; accepted so items round-trip. */
  @IsOptional()
  @IsBoolean()
  noteRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  timeRequired?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  commentHelpText?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  timeHelpText?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  categoryColor?: string | null;

  /**
   * @deprecated free-text timing is never used for system execution and is
   * discarded on save; use frequencyKind with its structured parameters.
   */
  @IsOptional()
  @IsString()
  frequency?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CarePlanDocumentLinkDto)
  documentLink?: CarePlanDocumentLinkDto | null;

  /**
   * Audit hint only (never stored on the item): where this item came from.
   * `ai_suggestion` for items applied from Generate Checklist.
   */
  @IsOptional()
  @IsIn(['ai_suggestion', 'previous_value'])
  changeSource?: 'ai_suggestion' | 'previous_value';

  /**
   * Audit hint only (never stored on the item): the AI suggestion as generated
   * (label, category, frequencyKind, commentRequired, timeRequired, ...), so
   * edits made before the first save are recorded against it.
   */
  @IsOptional()
  @IsObject()
  aiOriginal?: Record<string, unknown>;
}

export class PatientSafeZoneDto {
  @IsOptional()
  @IsUUID('all')
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  label: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  address: string;

  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;
}

export class CreatePatientDto {
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsString()
  @IsNotEmpty()
  lastName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(/^\+\d{1,3}[- ]\d{3}-\d{3}-\d{4}$/, {
    message:
      'Phone number  must be in the format +<country-code> <3-digits>-<3-digits>-<4-digits> or +<country-code>-<3-digits>-<3-digits>-<4-digits> (e.g., +1 123-456-7890 or +1-123-456-7890)',
  })
  phone: string;

  @IsString()
  @IsNotEmpty()
  address: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  buildingNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  apartmentNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  county?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  school?: string | null;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  status?: string;

  @IsOptional()
  @IsBoolean()
  evvException?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  allowTwoToOneCare?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  allowThreeToOneCare?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  mileageAllowed?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  medicationSupportRequired?: boolean;

  @IsOptional()
  @IsArray()
  @Transform(({ value }: { value: unknown }) => {
    if (!Array.isArray(value)) return value;
    return (value as unknown[]).map((item: unknown) =>
      typeof item === 'string' ? { label: item } : item,
    );
  })
  @ValidateNested({ each: true })
  @Type(() => CarePlanLabelItem)
  carePlanLabels?: CarePlanLabelItem[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  carePlanCustomOptions?: string[];

  @IsOptional()
  @IsUUID()
  careCoordinatorId?: string;

  @IsOptional()
  dspIds?: string[];

  /** Subset of `dspIds`: assigned DSPs who live with the client. */
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  livingWithDspIds?: string[];

  /** Org Designated Representative user IDs attached to this client. */
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  responsiblePartyIds?: string[];

  /**
   * Form-level Yes/No applied to every responsible-party link for this client.
   * Stored only in v1 — no field-level gating yet.
   */
  @IsOptional()
  @IsBoolean()
  accessToSensitiveInformation?: boolean;

  @IsOptional()
  @IsNumber()
  patientLatitude?: number;

  @IsOptional()
  @IsNumber()
  patientLongitude?: number;

  @IsDefined({ message: 'Available hours is required' })
  @IsNumber()
  @Min(0, { message: 'Available hours cannot be negative' })
  availableHours: number;

  @IsOptional()
  @IsDateString()
  dateOfService?: string;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Monthly hours allocation cannot be negative' })
  monthlyHoursAllocation?: number;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Available miles cannot be negative' })
  availableMiles?: number;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Monthly miles allocation cannot be negative' })
  monthlyMilesAllocation?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  primaryContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^\+\d{1,3}[- ]\d{3}-\d{3}-\d{4}$/, {
    message:
      'Primary contact phone must be in the format +<country-code> <3-digits>-<3-digits>-<4-digits> or +<country-code>-<3-digits>-<3-digits>-<4-digits> (e.g., +1 123-456-7890 or +1-123-456-7890)',
  })
  primaryContactPhone?: string;

  @IsOptional()
  @IsUUID()
  profileImageFileId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PATIENT_SAFE_ZONES, {
    message: 'A client can have at most 5 safe zones',
  })
  @ValidateNested({ each: true })
  @Type(() => PatientSafeZoneDto)
  safeZones?: PatientSafeZoneDto[];
}
