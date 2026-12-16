# Conexão com o ClickMassa: andamento

Registro único do que foi decidido, feito e do que falta. Atualize ao fim de cada etapa.
**Repositório público:** sem números internos, chaves, nomes, telefones ou e-mails de clientes. A análise completa fica nos
documentos internos da gestão, fora do repositório.

## Por que mudar

O Lever deixa de ser usado em **28/12/2026**. O ClickMassa passa a ser o CRM e responde por leads, conversas e fases. O Belle
continua responsável por agendamento, comparecimento e venda.

## Decisões da gestão (15/12/2026)

| Regra | Definição |
|---|---|
| Data de corte | lead criado até 13/12/2026 = Lever; a partir de 14/12/2026 = ClickMassa |
| SDR do lead | responsável da conversa; se não houver, carteira; se não houver, "Sem responsável" |
| SDR da venda | quem agendou no Belle; sem agendamento, carteira |
| Comparecimento | atendidos ÷ (atendidos + faltas), conta única no painel |
| Valor da venda | sempre o do Belle; diferença para o CRM é esperada, porque a venda fecha na unidade |
| Histórico do Lever | copiar até 23/12/2026; consulta por 60 dias, até 12/02/2027 |
| Reativação | fica como está até a gestão definir a estratégia |

## Etapas

✅ pronto · 🔄 em andamento · ⬜ a fazer

| Etapa | Resultado | Situação |
|---|---|---|
| S01 | API do ClickMassa testada | ✅ entrega conversas, responsável, origem, contatos, negócios e usuários; limite do plano de 60 chamadas por minuto |
| S02 | Ferramenta de cópia do Lever | 🔄 pronta; primeira cópia completa feita em 15/12, com todos os totais fechando; falta a definitiva de 23/12 |
| S02B | Painel lê a cópia do Lever | 🔄 programado e testado com o Lever inacessível; publicado em homologação em 15/12 (desligado); falta testar a ativação |
| S03 | Conta única de comparecimento | 🔄 programada na branch `claude/comparecimento-unico`; falta mostrar os números novos à gestão e publicar |
| S04 | Coleta do ClickMassa | 🔄 programada (`server/leadsClickmassa/`), junto com a S08 |
| S05 | Cálculo do desempenho por SDR | ⬜ |
| S06 | Quadro por SDR em homologação | ⬜ |
| S07 | Conferência com a gestão (semana de 14 a 19/12) | ⬜ |
| S08 | Funil SDR e Social pelo ClickMassa | 🔄 antecipada a pedido da gestão em 16/12; regras na seção 6.7 do CLAUDE.md |
| S09 | Faturamento pelo Belle | ⬜ |
| S10 | Quadro Avaliação × Cabine com as duas fontes | ⬜ |
| S11 | Qualidade e Parcerias | ⬜ depende de decisão |
| S12 | Retirar o código do Lever | ⬜ |

## Como usar a cópia do Lever (S02 e S02B)

No VPS, uma vez por ambiente, dentro de `/opt/drenesse/<ambiente>` e com o usuário `drenesse`:

```bash
node_modules/.bin/tsx server/historicoLever/cli.ts .cache/historico-lever            # copia e confere
node_modules/.bin/tsx server/historicoLever/cli.ts --ativar .cache/historico-lever/<cópia>
node_modules/.bin/tsx server/historicoLever/cli.ts --desativar                       # volta para a API
```

- A cópia guarda os painéis da empresa (fases, etiquetas e campos), cards, usuários e contatos. **Não guarda** conversas, painéis
  pessoais nem o histórico de mudança de fase, que a API não fornece.
- Os totais são conferidos com os do Lever. Cópia incompleta ou danificada não pode ser ativada.
- Ativar não exige publicar. As telas do Lever mostram até quando vão os dados.
- A cópia contém dados pessoais: fica só em `.cache` ou em pasta local fora do repositório e da nuvem. A ferramenta recusa
  pasta sincronizada.

## Diário

### 15/12/2026
- Auditoria do backend e comparação Lever × ClickMassa, só leitura.
- Vendas do ClickMassa conferidas com o Belle: o valor do CRM não serve como faturamento.
- Regras acima decididas pela gestão e plano aprovado.
- Chave só de leitura criada no ClickMassa (`CLICKMASSA_API_TOKEN`), válida até 31/03/2027.
- S02 e S02B programadas, com testes. Comparação do painel lendo o Lever ao vivo × lendo a cópia: 67 de 68 indicadores
  iguais; a diferença foi um card criado depois da cópia.
- Não testado: o cálculo do quadro Avaliação × Cabine SDR com a cópia, que depende do token do Belle. Testar em homologação.
- S03 programada em branch própria.
- S02 e S02B publicadas em homologação, sem ativar a cópia. A equipe usa homologação no dia a dia: ativar a cópia lá só
  depois que o painel oficial estiver no ar e em uso.
- Environment `producao` criado no GitHub **sem aprovador**, por decisão da gestão. Falta o secret
  `VPS_SSH_KEY_PRODUCAO`. Desde 16/12, sem ele o workflow Produção para com erro.
- Teste de conexão com o ClickMassa e aviso nas telas.

## Pendências

- [ ] Fazer a cópia no VPS e testar a ativação.
- [ ] Cópia definitiva em 23/12 e ativação **antes de 28/12**, em homologação e produção.
- [ ] Local privado para a segunda cópia.
- [ ] Tratar os fluxos do n8n que usam o Lever.
- [ ] Decidir se as conversas do Lever serão guardadas.
- [x] `CLICKMASSA_API_TOKEN` nos secrets do GitHub e scripts reinstalados no VPS (16/12).
- [ ] Decidir o que fazer com os leads que ainda chegam pelo Lever depois de 14/12.
- [ ] 29/01/2027: decidir se a cópia será apagada ou mantida.
