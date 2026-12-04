import { IsString, MaxLength, MinLength } from 'class-validator';

export class AddressDetailsQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  placeId: string;
}
