import { IsEmail, IsString, IsNotEmpty } from 'class-validator';
import { Transform } from 'class-transformer';
import { lowerCaseTransformer } from '../../../common/transformers/string.transformer';

export class ResendEmailDto {
  @IsEmail({}, { message: 'Invalid email address' })
  @IsString()
  @IsNotEmpty()
  @Transform(lowerCaseTransformer)
  email!: string;
}
