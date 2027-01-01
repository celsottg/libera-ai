import { describe, expect, it } from 'vitest';
import {
  cadastroSchema,
  emailRecuperacaoSchema,
  entrarSchema,
  perguntaSchema,
  redefinirSchema,
  respostaRecuperacaoSchema,
} from './formularios';

const cadastro = {
  nome: ' Luísa  Exemplo ',
  email: ' CLIENTE@example.test ',
  cpf: '123.456.789-09',
  senha: '  Exemplo fictício  ',
  pergunta: 'FILME_FAVORITO',
  resposta: ' CAFe\u0301! ',
};

describe('formulários de identidade', () => {
  it('normaliza cadastro antes de validar e preserva a senha sem nenhum tratamento', () => {
    expect(cadastroSchema.parse(cadastro)).toEqual({
      ...cadastro,
      nome: 'Luísa  Exemplo',
      email: 'cliente@example.test',
      cpf: '12345678909',
      resposta: 'café!',
    });
  });

  it('marca a resposta que coincide com a senha normalizada', () => {
    const result = cadastroSchema.safeParse({
      ...cadastro,
      senha: '  FRASE FICTÍCIA! ',
      resposta: 'frase   fictícia!',
    });
    expect(result.error?.issues[0]?.path).toEqual(['resposta']);
  });

  it('marca a resposta igual à senha mesmo se outro campo for inválido', () => {
    const result = cadastroSchema.safeParse({
      ...cadastro,
      pergunta: '',
      cpf: '',
      senha: '  FRASE FICTÍCIA! ',
      resposta: 'frase   fictícia!',
    });
    expect(result.error?.issues.map(({ path }) => path)).toContainEqual([
      'resposta',
    ]);
  });

  it.each([
    ['nome', ' '],
    ['nome', '\0Nome'],
    ['nome', '🙂'.repeat(151)],
    ['email', 'ficticio..teste@example.test'],
    ['email', 'a'.repeat(242) + '@example.test'],
    ['cpf', '12345678900'],
    ['senha', '🙂'.repeat(14)],
    ['senha', 'é'.repeat(36) + 'a'],
    ['pergunta', ''],
    ['pergunta', 'DESCONHECIDA'],
    ['resposta', ' \t '],
    ['resposta', '🙂'.repeat(201)],
  ])('recusa %s fora do contrato', (field, value) => {
    const result = cadastroSchema.safeParse({ ...cadastro, [field]: value });
    expect(result.error?.issues.map(({ path }) => path)).toContainEqual([
      field,
    ]);
  });

  it('aceita os limites por pontos de código e um e-mail válido no domínio', () => {
    const result = cadastroSchema.parse({
      ...cadastro,
      nome: '🙂'.repeat(150),
      email: "cliente'+'teste@example.test",
      senha: '🙂'.repeat(15),
      resposta: '🙂'.repeat(200),
    });
    expect(result.senha).toBe('🙂'.repeat(15));
  });

  it('mantém espaços, composição e limite de login, mesmo para uma senha curta', () => {
    for (const senha of [' ', ' E\u0301 ', 'é'.repeat(36)]) {
      expect(entrarSchema.parse({ email: cadastro.email, senha })).toEqual({
        email: 'cliente@example.test',
        senha,
      });
    }
    for (const senha of ['', 'é'.repeat(36) + 'a']) {
      expect(
        entrarSchema.safeParse({ email: cadastro.email, senha }).success,
      ).toBe(false);
    }
  });

  it('compara as novas senhas exatamente e marca o campo de confirmação', () => {
    const novaSenha = ' Frase fictícia ';
    expect(
      redefinirSchema.parse({ novaSenha, confirmacaoSenha: novaSenha }),
    ).toEqual({
      novaSenha,
      confirmacaoSenha: novaSenha,
    });
    const discordante = redefinirSchema.safeParse({
      novaSenha,
      confirmacaoSenha: novaSenha.normalize('NFC') + ' ',
    });
    expect(discordante.error?.issues[0]?.path).toEqual(['confirmacaoSenha']);
    expect(
      redefinirSchema
        .safeParse({
          novaSenha: 'É'.repeat(37),
          confirmacaoSenha: 'É'.repeat(37),
        })
        .error?.issues.map(({ path }) => path),
    ).toEqual([['novaSenha']]);
    expect(
      redefinirSchema
        .safeParse({ novaSenha: 'curta', confirmacaoSenha: 'outra' })
        .error?.issues.map(({ path }) => path),
    ).toEqual([['novaSenha'], ['confirmacaoSenha']]);
  });

  it('apara o CPF do formulário antes de validar', () => {
    expect(
      cadastroSchema.parse({ ...cadastro, cpf: '  123.456.789-09 ' }).cpf,
    ).toBe('12345678909');
  });

  it('aplica as mesmas regras de pergunta e normalização nos formulários menores', () => {
    expect(emailRecuperacaoSchema.parse({ email: cadastro.email })).toEqual({
      email: 'cliente@example.test',
    });
    expect(
      respostaRecuperacaoSchema.parse({ resposta: cadastro.resposta }),
    ).toEqual({ resposta: 'café!' });
    expect(
      perguntaSchema.parse({
        pergunta: cadastro.pergunta,
        resposta: cadastro.resposta,
      }),
    ).toEqual({
      pergunta: cadastro.pergunta,
      resposta: 'café!',
    });
  });
});
