\# ExpedTec



Sistema interno de retirada de mercadorias por QR code do Grupo Tecfag.



O faturamento gera um QR único para cada nota fiscal pronta. A expedição lê o QR pela câmera do celular ou computador, confere a NF, identifica o retirante com foto do documento e do veículo, e registra a retirada. O QR é de uso único e expira.



\---



\## Stack



\- Node.js 22 ou superior, com `node:sqlite` nativo — testado em Node 26

\- Express 4, `cookie-parser`, `qrcode`

\- Frontend em HTML, CSS e JavaScript puro, sem etapa de build

\- PWA com service worker, instalável em celular e desktop

\- `jsQR` para decodificar o QR pela câmera no navegador



> ⚠️ Não use `better-sqlite3`. Ele exige compilar código nativo, o que pede Python e Visual Studio Build Tools no Windows. O projeto usa o SQLite embutido no próprio Node, então `npm install` funciona sem nada disso.



\---



\## Requisitos



\- Node.js 22 ou superior

\- Navegador atualizado, Chrome ou Edge no desktop, Safari ou Chrome no celular



Confira a versão:



```bash

node -v

```



Se aparecer versão abaixo de 22, o `server.js` não sobe, porque `node:sqlite` não existe em versões anteriores.



\---



\## Instalação



```bash

git clone https://github.com/SEU-USUARIO/expedtec.git

cd tecfag-retirada-qr

npm install

```



Se você já tem a pasta no computador, pule o clone.



\---



\## Rodar



```bash

npm start

```



O servidor sobe em `http://localhost:3000`.



O banco é criado automaticamente na primeira execução, em `data/tecfag.db`, já com as tabelas e os dados de exemplo. Não é preciso rodar migração.



Para desenvolvimento com recarga automática:



```bash

node --watch server.js

```



\---



\## Estrutura



```text

tecfag-retirada-qr/

├── server.js              Servidor Express, rotas e banco

├── package.json

├── reset-admin.mjs        Redefine a senha do admin

├── criar-usuario.mjs      Cria usuário direto no banco

├── data/

│   └── tecfag.db          Banco SQLite (não versionar)

└── public/

&#x20;   ├── index.html         Aplicação inteira: layout, telas e lógica

&#x20;   ├── jsQR.js            Biblioteca de leitura de QR

&#x20;   ├── manifest.webmanifest

&#x20;   ├── sw.js              Service worker

&#x20;   ├── logo-expedtec.png  Logo do cabeçalho e do login

&#x20;   └── icone-512.png      Ícone do app e favicon

```



\---



\## Acessos iniciais



Criados na primeira execução do servidor.



| Usuário     | Senha inicial      | Perfil       |

|-------------|--------------------|--------------|

| admin       | admin123           | Administrador|

| expedicao   | expedicao123       | Operação     |

| faturamento | faturamento123     | Faturamento  |

| auditoria   | auditoria123       | Auditoria    |



> ⚠️ Troque todas essas senhas antes de colocar o sistema em rede. Elas estão escritas no código e qualquer pessoa com acesso ao repositório as conhece.



\---



\## Permissões



Cada usuário recebe um conjunto de permissões, independente do perfil. O perfil apenas sugere um conjunto inicial.



| Chave                   | O que libera                                  |

|-------------------------|-----------------------------------------------|

| `operacao.retirada`     | Registrar retiradas por QR code               |

| `faturamento.visualizar`| Consultar notas fiscais                       |

| `faturamento.gerar\_qr`  | Emitir QR de retirada para uma NF              |

| `tokens.visualizar`     | Consultar os QR emitidos                      |

| `tokens.revogar`        | Cancelar um QR antes do uso                   |

| `auditoria.visualizar`  | Consultar o registro de ações                 |

| `admin.usuarios`        | Criar e editar acessos e permissões           |

| `admin.config`          | Alterar configurações do sistema              |



Perfis sugeridos:



| Perfil      | Permissões                                                   |

|-------------|--------------------------------------------------------------|

| admin       | Todas as oito                                                |

| operacao    | `operacao.retirada`, `tokens.visualizar`                     |

| faturamento | `faturamento.visualizar`, `faturamento.gerar\_qr`, `tokens.visualizar` |

| auditor     | `auditoria.visualizar`, `tokens.visualizar`                  |



\---



\## Fluxo de retirada



1\. \*\*Leitura do QR\*\* — o operador toca no quadro animado e abre a câmera, ou digita o token manualmente

2\. \*\*Dados da NF\*\* — o sistema mostra número, cliente, valor, volumes e data de faturamento

3\. \*\*Identificação do retirante\*\* — tipo, nome, CPF ou CNPJ, placa, foto do documento e foto do veículo

4\. \*\*Confirmação\*\* — revisão dos dados antes de gravar

5\. \*\*Sucesso\*\* — comprovante com número da retirada



O QR contém apenas o token, nunca dados da NF. Formato: `tk\_` seguido de 21 caracteres aleatórios. Uso único, expiração configurável.



\---



\## Configurações



A validade do QR fica na tabela `configuracoes`, chave `validade\_dias`, entre 1 e 30 dias. O padrão é 7. Editável na tela \*\*Configurações\*\*, por quem tem `admin.config`.



\---



\## API



Todas as rotas respondem JSON. A sessão vai em cookie `httpOnly`, com validade de 8 horas.



| Método | Rota                              | Exige                          |

|--------|-----------------------------------|--------------------------------|

| POST   | `/api/auth/login`                 | —                              |

| POST   | `/api/auth/logout`                | Sessão                         |

| GET    | `/api/auth/me`                    | Sessão                         |

| GET    | `/api/notas`                      | `faturamento.visualizar`       |

| GET    | `/api/notas/resumo`               | `faturamento.visualizar`       |

| POST   | `/api/notas/:id/token`            | `faturamento.gerar\_qr`         |

| GET    | `/api/tokens`                     | `tokens.visualizar`            |

| POST   | `/api/tokens/:id/revogar`         | `tokens.revogar`               |

| GET    | `/api/retiradas/validar/:token`   | `operacao.retirada`            |

| POST   | `/api/retiradas`                  | `operacao.retirada`            |

| GET    | `/api/usuarios`                   | `admin.usuarios`               |

| POST   | `/api/usuarios`                   | `admin.usuarios`               |

| PUT    | `/api/usuarios/:id`               | `admin.usuarios`               |

| PUT    | `/api/usuarios/:id/senha`         | `admin.usuarios`               |

| POST   | `/api/usuarios/:id/status`        | `admin.usuarios`               |

| POST   | `/api/usuarios/:id/resetar-senha` | `admin.usuarios`               |

| PUT    | `/api/conta/senha`                | Sessão                         |

| GET    | `/api/auditoria`                  | `auditoria.visualizar`         |

| GET    | `/api/config`                     | `admin.config`                 |

| PUT    | `/api/config`                     | `admin.config`                 |



\---



\## Scripts utilitários



Ambos rodam na raiz do projeto e escrevem direto no banco. Pare o servidor antes.



\*\*Redefinir a senha do admin\*\*



```bash

node reset-admin.mjs TecfagAdmin2026

```



\*\*Criar ou atualizar um usuário com acesso total\*\*



```bash

node criar-usuario.mjs

```



Edite as constantes de nome, login, e-mail e senha no topo do arquivo antes de rodar. O script é idempotente: se o usuário existir, ele atualiza em vez de duplicar.



> ⚠️ Os dois scripts encerram as sessões abertas do usuário afetado, o que derruba qualquer janela ainda logada com a senha antiga.



\---



\## Instalar como app



O sistema é um PWA. No celular, abre pelo navegador e usa o menu para adicionar à tela inicial. No desktop, o Chrome e o Edge mostram um ícone de instalação na barra de endereço.



O nome do atalho vem do `manifest.webmanifest`, `short\_name: "ExpedTec"`.



> ⚠️ Em app já instalado, mudar nome ou ícone exige desinstalar e instalar de novo. O sistema guarda o rótulo do momento da instalação.



\---



\## Câmera e HTTPS



A câmera só funciona em `https://` ou em `localhost`. Isso é regra do navegador, não configuração do sistema.



Abrir o sistema no celular pelo IP da máquina (`http://192.168.x.x:3000`) faz a página carregar, mas o botão da câmera falha com erro de permissão ou de contexto inseguro.



Para testar no celular pela rede local, use um túnel:



```bash

cloudflared tunnel --url http://localhost:3000

```



O comando devolve um endereço `https://algo.trycloudflare.com`. Abra esse endereço no celular e a câmera responde.



Em produção, publique atrás de um proxy com certificado, como Nginx com Let's Encrypt, ou use o túnel de forma permanente.



\---



\## Segurança



\- Senhas guardadas como hash `scrypt` com salt aleatório por usuário, no formato `salt:hash`

\- Comparação com `timingSafeEqual`, evitando ataque por tempo de resposta

\- Sessão em cookie `httpOnly`, `sameSite=lax`, 8 horas

\- Trocar a senha encerra as outras sessões do usuário, mantendo só a atual

\- Desativar um usuário apaga todas as sessões dele

\- Um admin não consegue desativar o próprio acesso nem remover de si a permissão `admin.usuarios`

\- Auditoria registra ação, entidade, IP do dispositivo e resultado, nunca senhas

\- Permissões enviadas pelo navegador são filtradas contra a lista fixa no servidor



Pontos de atenção:



> ⚠️ A senha padrão de novos usuários é fixa, `Tecfag@123`. Quem souber disso pode entrar como um usuário recém-criado antes do dono trocar. Se o sistema ficar exposto, vale obrigar a troca no primeiro acesso.



> ⚠️ A pasta `data/` guarda o banco com hashes de senha e fotos de documentos dos retirantes. Nunca versione e nunca compartilhe.



\---



\## .gitignore



Crie na raiz antes do primeiro commit:



```text

node\_modules/

data/

\*.db

\*.db-wal

\*.db-shm

.env

Thumbs.db

.DS\_Store

```



\---



\## Problemas comuns



| Sintoma | Causa provável | Solução |

|---------|----------------|---------|

| `Cannot GET /arquivo.html` | Arquivo fora de `public`, ou salvo como `.txt` | Confira com `dir public`. Renomeie se necessário |

| `ERR\_MODULE\_NOT\_FOUND: express` | `npm install` não concluiu | Rode `npm install` de novo |

| `find Python` no `npm install` | Dependência nativa como `better-sqlite3` | Remova a dependência, o projeto usa `node:sqlite` |

| Câmera não abre | Endereço `http` com IP | Use `localhost` ou túnel HTTPS |

| `NotAllowedError` | Permissão negada no navegador | Libere a câmera no ícone de cadeado do endereço |

| `NotReadableError` | Câmera em uso por outro programa | Feche Teams, Zoom ou OBS |

| Senha do admin esquecida | — | `node reset-admin.mjs NovaSenha` |

| Nome do app não muda no celular | App já instalado | Desinstale e instale de novo |

| Alteração no HTML não aparece | Service worker com cache antigo | Suba a versão em `sw.js` e use `Ctrl+F5` |



\---



\## Uso interno



Projeto de uso interno do Grupo Tecfag. Não distribuir.

