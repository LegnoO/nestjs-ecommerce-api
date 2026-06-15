import { Controller, Post, Get, Body, UseGuards, Req, Res, Query, HttpCode, HttpStatus } from '@nestjs/common';
import { type Request, type Response } from 'express';
import { AuthService } from './auth.service';

import { LocalAuthGuard } from './guards/local-auth.guard';
import { GoogleAuthGuard } from './guards/google-auth.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { type AuthenticatedUser, CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { ConfigService } from '@nestjs/config';
import { UAParser } from 'ua-parser-js';
import { type AuthUser, type RequestWithUser } from './types/auth-request.type';
import { RegisterDto } from './dto/register.dto';
import { parseDeviceMeta } from './utils/device-parser.util';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { THROTTLE_MAIL } from '@/src/common/constants/throttle.constant';
import { Throttle } from '@nestjs/throttler';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private configService: ConfigService,
  ) {}

  // ─── Dev Debug Local ────────────────────────────────────────────────────────────────
  @Public()
  @Post('check-local')
  @HttpCode(HttpStatus.OK)
  debugLocal(@Req() req: RequestWithUser) {
    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    const parser = new UAParser(userAgent);
    console.log({
      browser: parser.getBrowser(),
      os: parser.getOS(),
    });
    console.log({
      message: 'LocalAuthGuard passed',
      userInsideRequest: req.user,
      meta: {
        ip: req.ip,
        ua: req.headers['user-agent'],
        deviceName: req.headers['x-device-name'],
      },
    });
    return {
      message: 'LocalAuthGuard passed',
      userInsideRequest: req.user,
      meta: {
        ip: req.ip,
        ua: req.headers['user-agent'],
        deviceName: req.headers['x-device-name'],
      },
    };
  }

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.authService.register(dto, res, parseDeviceMeta(req));
  }

  @Public()
  @UseGuards(LocalAuthGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() _loginDto: LoginDto, @Req() req: RequestWithUser, @Res({ passthrough: true }) res: Response) {
    return this.authService.login(req.user, res, parseDeviceMeta(req));
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }

  @Public()
  @Get('verify-email')
  verifyEmail(@Query('token') token: string) {
    return this.authService.verifyEmail(token);
  }

  @Public()
  @Throttle(THROTTLE_MAIL)
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() forgotPasswordDto: ForgotPasswordDto) {
    await this.authService.forgotPassword(forgotPasswordDto.email);
    return { message: 'OTP đã được gửi đến email của bạn' };
  }

  @Public()
  @Throttle(THROTTLE_MAIL)
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto.token, dto.newPassword);
    return { message: 'Đặt lại mật khẩu thành công, vui lòng đăng nhập lại' };
  }

  // ─── Google OAuth ─────────────────────────────────────────────────────────────
  @Public()
  @UseGuards(GoogleAuthGuard)
  @Get('google')
  googleLogin() {
    // Redirect handled by passport
  }

  @Public()
  @UseGuards(GoogleAuthGuard)
  @Get('google/callback')
  async googleCallback(@Req() req: RequestWithUser, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.login(req.user, res, parseDeviceMeta(req));
    const frontendUrl = this.configService.get<string>('FRONTEND_URL');
    res.redirect(`${frontendUrl}/auth/callback?accessToken=${result.accessToken}&deviceId=${result.deviceId}`);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Req() req: RequestWithUser) {
    const refreshToken = req.cookies?.['refresh_token'];
    return this.authService.refresh(refreshToken, parseDeviceMeta(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Req() req: RequestWithUser, @Res({ passthrough: true }) res: Response, @CurrentUser() user: AuthUser) {
    const refreshToken = req.cookies?.['refresh_token'];
    res.clearCookie('refresh_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
    });
    return this.authService.logout(refreshToken, user.jti, user.exp);
  }

  // ─── Logout All Devices ───────────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  logoutAll(@CurrentUser() user: AuthUser) {
    return this.authService.logoutAll(user.id, user.jti, user.exp);
  }

  @UseGuards(JwtAuthGuard)
  @Get('devices')
  getDevices(@CurrentUser() user: AuthUser) {
    return this.authService.getActiveDevices(user.id);
  }
}
