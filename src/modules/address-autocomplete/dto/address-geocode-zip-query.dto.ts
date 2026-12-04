import { IsString, Length, Matches } from 'class-validator';

export class AddressGeocodeZipQueryDto {
  @IsString()
  @Length(5, 5)
  @Matches(/^\d{5}$/)
  zipCode: string;
}
