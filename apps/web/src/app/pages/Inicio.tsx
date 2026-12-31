import { Link } from 'react-router';
import { pathFor } from '../routes/model';
import { Aviso } from '../../shared/ui/Aviso';

export function Inicio() {
  return (
    <>
      <div className="grupo">
        <h1>Simule, solicite e acompanhe seu crédito em um só lugar</h1>
        <p>
          O Libera Aí é uma plataforma de solicitação e análise de crédito,
          desenvolvida como projeto de pós-graduação da FIAP.
        </p>
      </div>
      <div className="inicio-acoes">
        <Link className="botao botao-primary" to={pathFor('cadastro')}>
          Criar conta
        </Link>
        <Link className="botao botao-secondary" to={pathFor('entrar')}>
          Entrar
        </Link>
      </div>
      <div className="inicio-etapas">
        <section className="cartao">
          <h2>Simule</h2>
          <p>
            Escolha a modalidade, o valor e o prazo. As parcelas são calculadas
            pela Tabela Price.
          </p>
        </section>
        <section className="cartao">
          <h2>Solicite</h2>
          <p>
            Informe sua renda e envie os documentos de identidade e de renda.
          </p>
        </section>
        <section className="cartao">
          <h2>Acompanhe</h2>
          <p>
            Veja cada etapa da análise, converse com o analista e responda à
            proposta.
          </p>
        </section>
      </div>
      <Aviso title="Demonstração acadêmica">
        Use apenas nomes, CPFs, respostas e documentos fictícios.
      </Aviso>
    </>
  );
}
