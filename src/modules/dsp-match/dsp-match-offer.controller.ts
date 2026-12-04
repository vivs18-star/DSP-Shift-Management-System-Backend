import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DspMatchOfferService } from './dsp-match-offer.service';
import { RespondDspMatchOfferDto } from './dto/respond-dsp-match-offer.dto';

@ApiTags('DSP Match Offer')
@Controller('dsp-match-offer')
export class DspMatchOfferController {
  constructor(private readonly dspMatchOfferService: DspMatchOfferService) {}

  @Get(':token')
  @ApiOperation({ summary: 'Read a DSP match offer without PHI' })
  peek(@Param('token') token: string) {
    return this.dspMatchOfferService.peekOffer(token);
  }

  @Post(':token')
  @ApiOperation({ summary: 'Accept or decline a DSP match offer' })
  respond(@Param('token') token: string, @Body() dto: RespondDspMatchOfferDto) {
    return this.dspMatchOfferService.respondToOffer(token, dto.choice);
  }
}
