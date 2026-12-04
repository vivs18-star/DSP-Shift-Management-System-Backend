import { IsString, MaxLength, MinLength } from 'class-validator';

export class AddressGeocodeQueryDto {
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  address: string;
}
