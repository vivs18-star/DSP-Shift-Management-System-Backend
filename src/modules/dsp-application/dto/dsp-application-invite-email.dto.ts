import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class UpdateDspApplicationInviteEmailTemplateDto {
  @IsString()
  @MaxLength(200)
  subject: string;

  @IsString()
  body: string;
}

export class BulkDspApplicationInviteEmailDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsEmail({}, { each: true })
  emails: string[];
}

export class SingleDspApplicationInviteEmailDto {
  @IsEmail()
  to: string;

  /**
   * Deprecated and ignored (FE-17). The link is always built on the server
   * from FRONTEND_BASE_URL and the org's application token, like bulk invite.
   * Still accepted so the current frontend, which sends it, is not rejected
   * by `forbidNonWhitelisted`.
   */
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  applicationUrl?: string;
}
