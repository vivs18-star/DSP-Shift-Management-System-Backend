import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  Min,
  IsPositive,
  IsString,
  Matches,
} from 'class-validator';
import { GeofenceDistanceUnit } from '@common/constants/clock-out-reminder.constants';
import { CompletedShiftsLockUnit } from '@common/utils/completed-shift-lock.util';
import {
  DSP_VIEW_BLOCK_DEFAULT_ORDER,
  type DspViewBlockId,
} from '../dsp-view-block-order';

export class CreateOrganizationDto {
  @IsOptional()
  @IsPositive()
  geofenceTolerance?: number;

  @IsOptional()
  @IsEnum(GeofenceDistanceUnit)
  geofenceToleranceUnit?: GeofenceDistanceUnit;

  @IsOptional()
  @IsInt()
  @IsPositive()
  geofenceSuggestionClockInCount?: number;

  @IsOptional()
  @IsInt()
  dataRetention?: number;

  @IsOptional()
  @IsPositive()
  clockOutReminderDistanceValue?: number;

  @IsOptional()
  @IsEnum(GeofenceDistanceUnit)
  clockOutReminderDistanceUnit?: GeofenceDistanceUnit;

  @IsOptional()
  @IsPositive()
  clockOutReminderHours?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  completedShiftsLockValue?: number;

  @IsOptional()
  @IsEnum(CompletedShiftsLockUnit)
  completedShiftsLockUnit?: CompletedShiftsLockUnit;

  @IsOptional()
  @IsBoolean()
  carePlanRenewalEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @IsPositive()
  carePlanRenewalDays?: number;

  @IsOptional()
  @Matches(/^([01]?\d|2[0-3]):[0-5]\d$/, {
    message: 'checkTime must be in HH:mm format',
  })
  carePlanRenewalCheckTime?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(DSP_VIEW_BLOCK_DEFAULT_ORDER.length)
  @ArrayMaxSize(DSP_VIEW_BLOCK_DEFAULT_ORDER.length)
  @IsString({ each: true })
  @IsIn(DSP_VIEW_BLOCK_DEFAULT_ORDER, { each: true })
  dspViewBlockOrder?: DspViewBlockId[];

  @IsOptional()
  @IsBoolean()
  familyCurrentShiftNotesVisible?: boolean;

  @IsOptional()
  @IsBoolean()
  familyPreviousShiftNotesVisible?: boolean;

  @IsOptional()
  @Min(0)
  mileageLowBalanceThreshold?: number;
}
