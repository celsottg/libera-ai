import { DiscoveryModule } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { CreditoModule } from './modules/credito/credito.module';
import { IdentidadeModule } from './modules/identidade/identidade.module';
import { IndicadoresModule } from './modules/indicadores/indicadores.module';
import { SolicitacoesModule } from './modules/solicitacoes/solicitacoes.module';

@Module({
  imports: [
    DiscoveryModule,
    IdentidadeModule,
    CreditoModule,
    SolicitacoesModule,
    IndicadoresModule,
  ],
})
export class AppModule {}
