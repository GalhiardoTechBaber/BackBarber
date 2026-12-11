# API da barbearia

Prefixo local pelo Vite: `/api/lojas/estacao11.test`. Use o domínio cadastrado para outras lojas. Envie JSON nas escritas. Datas de agenda usam `AAAA-MM-DD` no fuso da loja. Instantes de reserva usam ISO UTC com sufixo `Z`. Dinheiro é representado em centavos.

## Acesso

| Método e caminho | Dados ou finalidade |
| --- | --- |
| POST /clientes | nome, email e telefone. Envia o link para definir senha e confirmar o endereço (202) |
| POST /auth/confirmar-email | token e senha de 12 a 256 caracteres. Confirma a conta com um link de uso único válido por 30 minutos (204) |
| POST /auth/reenviar-confirmacao | email. Resposta genérica (202), com intervalo mínimo de um minuto entre envios |
| POST /auth/alterar-senha | Sessão ativa, tipo, senhaAtual e senha. A nova senha invalida as sessões anteriores (204) |
| POST /clientes/google | credential retornada pelo botão oficial do Google. Abre uma sessão de cliente (204) |
| POST /clientes/login | email, senha. Abre a sessão de cliente (204) |
| GET /clientes/me | Perfil do cliente autenticado |
| POST /login | Login da equipe com email e senha. Abre a sessão de equipe (204) |
| GET /gestao/me | Papel, usuário, profissional e loja da sessão da equipe |
| POST /auth/recuperar | email e tipo (cliente ou equipe). Com envio de e-mail configurado, retorna 202 para pedidos válidos |
| POST /auth/redefinir | token e senha. Um link vale por 15 minutos e pode ser usado uma vez |

O navegador envia o cookie de sessão com `credentials: "include"`. O JWT tem validade de uma hora. A API emite um cookie `__Host-` por perfil e domínio da loja, com `HttpOnly`, `Secure`, `SameSite=None` e `Partitioned` para o React publicado em um site diferente da API. O backend confere a sessão no banco, o vínculo com a loja e a versão da senha. `GET /auth/sessao` indica os perfis conectados. `POST /auth/sair/cliente` e `POST /auth/sair/equipe` revogam a sessão correspondente.

Para escritas, envie a origem cadastrada em `FRONTEND_ORIGINS` e o cabeçalho `X-Barbearia-CSRF: 1`. O React já faz isso. O servidor confere também o domínio da loja. Ao usar o proxy local do Vite, abra `http://localhost:5173`.

Os limites compartilhados entre instâncias usam janelas de 10 minutos. Login permite 30 tentativas por IP e 10 por e-mail por loja, somando cliente e equipe. Cadastro e redefinição permitem 12 por IP cada. Recuperação permite 12 por IP e 3 por e-mail por loja. Criação e reagendamento pelo cliente compartilham 30 por IP. O excesso retorna 429 com `Retry-After` em segundos. O SAM também configura o API Gateway com alvo de 50 requisições por segundo e rajada de 100 para a API.

**Primeiro gestor.** No arquivo privado `.env.setup`, acrescente `GESTOR_EMAIL` e `GESTOR_SENHA` (12 a 256 caracteres) para uma nova conta. Com o domínio da loja e a conexão administrativa já preenchidos, rode `npm run build` e `npm run db:cadastrar-gestor` dentro de `backend`. O acesso do barbeiro continua individual.

O Amazon SES envia os links pela identidade configurada no SAM. Em desenvolvimento, `SMTP_URL` permite usar um servidor de e-mail de teste. O domínio do link vem da origem permitida para a loja. O token vai no fragmento, e a tela pede confirmação antes de enviá-lo por POST. O cadastro e o reenvio usam a mesma resposta para endereços existentes ou desconhecidos. Consulte [a configuração do SES e do Google](SAM.md#e-mail-e-login-com-google).

## Cliente e agenda

| Método e caminho | Dados ou finalidade |
| --- | --- |
| GET /catalogo | Marca, contatos, serviços e profissionais da loja |
| GET /horarios | Query com dia, profissionalId e servicoIds separados por vírgula |
| POST /agendamentos | Atalho autenticado para POST /clientes/me/agendamentos. Usa o cliente da sessão |
| POST /clientes/me/agendamentos | Reserva vinculada ao JWT do cliente com profissionalId, servicoIds (lista ordenada) e inicio |
| GET /clientes/me/agendamentos | Histórico da própria conta |
| GET /clientes/me/agendamentos/:id | Detalhes da própria reserva |
| POST /clientes/me/agendamentos/:id/cancelar | Cancela uma reserva futura confirmada |
| POST /clientes/me/agendamentos/:id/reagendar | profissionalId, servicoIds e inicio. Devolve o novo id. Um conflito preserva a reserva anterior |
| GET /agenda?dia=AAAA-MM-DD | Agenda diária do barbeiro ou da loja para gestor |

## Equipe e gestão

| Método e caminho | Acesso e finalidade |
| --- | --- |
| GET /gestao/agendamentos | Equipe. Filtros opcionais de, ate, status e busca por nome do cliente |
| GET /gestao/agendamentos/:id | Equipe. Atendimento, itens, contato e pagamento |
| POST /gestao/agendamentos | Gestor. Reserva com nome, telefone ou email, profissionalId, servicoIds e inicio |
| POST /gestao/agendamentos/:id/cancelar ou /concluir | Equipe. Altera o estado de um atendimento confirmado |
| POST /gestao/agendamentos/:id/reagendar | Equipe. Usa o mesmo corpo de reagendamento do cliente |
| PUT /gestao/agendamentos/:id/pagamento | Gestor. Corpo com pago (booleano). Exige atendimento concluído |
| GET ou POST /gestao/bloqueios | Equipe. Lista bloqueios ou cria um com profissionalId, inicio, fim e motivo |
| DELETE /gestao/bloqueios/:id | Equipe. Libera o período |
| GET ou POST /gestao/servicos | Gestor. Lista serviços ou cria com nome, descricao, preco_centavos e duracao_minutos. Aceita ativo e foto_path |
| PUT /gestao/servicos/:id | Gestor. Salva a ficha completa, inclusive o estado ativo |
| GET ou POST /gestao/profissionais | Gestor. Lista fichas ou cria com nome, email, senha, servicoIds, especialidade, ativo, horários e foto_path |
| PUT /gestao/profissionais/:id | Gestor. Salva a ficha e a seleção de serviços. horários opcionais no campo horarios |
| GET ou PUT /gestao/configuracoes | Gestor. Nome, telefone, endereco, fuso, cor_primaria e logo_path |
| PUT /gestao/expediente | Gestor. Recebe horarios e opcionalmente aplicarAEquipe para substituir as escalas individuais |
| GET /gestao/dashboard?dia=AAAA-MM-DD | Gestor. Quantidade, receita prevista e recebida, novos clientes e minutos de ocupação por profissional |

O profissional só acessa os próprios atendimentos, bloqueios e resultados. Cada horário contém `dia_semana` (segunda = 1), `inicio` e `fim` em HH:MM. Uma pausa de almoço separa o dia em dois intervalos.

## Financeiro e comissões

| Método e caminho | Dados ou finalidade |
| --- | --- |
| PUT /gestao/profissionais/:id/comissao | Gestor. percentual entre 0 e 100, fixo_centavos inteiro. Vigência a partir do mês atual da loja |
| GET /financeiro/comissoes?mes=AAAA-MM | Gestor vê a equipe. Barbeiro vê seu próprio resultado |

O relatório usa o mês do atendimento no fuso da barbearia. Soma os serviços **concluídos e pagos**, aplica o percentual ao faturamento mensal e arredonda a comissão ao centavo antes de acrescentar o fixo. A taxa vigente é a última cadastrada até o mês consultado. Uma nova taxa neste mês preserva a taxa dos meses anteriores. Sem taxa cadastrada, percentual e fixo valem zero. A marcação de pagamento registra o recebimento no sistema.

Respostas usuais incluem 400 para entrada inválida, 401 para sessão expirada, 403 para permissão, 404 para um registro fora do alcance do usuário e 409 para conflito de horário ou de estado.
