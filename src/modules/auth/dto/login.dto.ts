import { IsEmail, IsString, IsNotEmpty } from 'class-validator';
import { Transform } from 'class-transformer';
import { lowerCaseTransformer } from '../../../common/transformers/string.transformer';

export class LoginDto {
  @IsEmail()
  @Transform(lowerCaseTransformer)
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;
}
