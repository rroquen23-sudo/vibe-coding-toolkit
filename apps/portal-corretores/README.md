# Portal do Corretor — Águas do Vale Empreendimentos

Static site + Firebase (Auth + Firestore). Free tier (Spark plan), no server, no build step.
User-facing guide below is in Portuguese because the operators are Brazilian.

## O que tem

- Login: **Continuar com Google** ou **e-mail e senha**. Todo cadastro novo entra como *pendente* até o admin aprovar.
- Abas do corretor:
  - Disponibilidade: mapa colorido (verde, amarelo, vermelho) e tabela de preços.
  - Simulador: entrada mínima de 6,66%; entrada maior reduz as parcelas.
  - Reservas: reservar e cancelar.
  - Vendas: ficha de aprovação com CPF validado, plano, entrada parcelada e crédito de distrato.
  - Leads (CRM): só equipe interna e admin. O admin repassa leads pelo botão "Ver sem corretor" (filtra os leads sem corretor) e escolhe o corretor na coluna "Corretor".
  - Agenda.
  - Pré-cadastros.
  - Comissões: faixas progressivas do mês e super meta.
- Aba Admin:
  - aprovar ou desativar corretores;
  - aprovar ou recusar vendas e descontos;
  - distribuir leads por rodízio, escolhendo quem participa;
  - importar lotes colando do Sheets;
  - editar as regras de cada empreendimento.
- Segurança: `firestore.rules` garante no servidor que cada corretor só vê os próprios leads, vendas e reservas, e que só o admin altera preços e aprova vendas.

## Acesso por empreendimento

- Lotes, preços, reservas, propostas e vendas só funcionam para o empreendimento liberado em `users.empsLiberados` (só o admin altera). `parcerias` é apenas o pedido do corretor. Equipe e admin veem tudo.
- Admin > Usuários do portal: marque as caixas "Acesso liberado". Ao aprovar, é liberado o que o corretor pediu e já está visível aos corretores.
- No primeiro deploy, `tools/migrar-acesso.mjs` copia `users`, `lotes`, `empreendimentos` e `config` para `backups/` (nenhum cliente lê) e libera o Paraíso Prime para os corretores já ativos. Apague essa cópia depois de 90 dias (contém dados pessoais).

## Colocar no ar (uma vez, cerca de 30 min)

1. **Criar o projeto:** acesse console.firebase.google.com, clique em **Adicionar projeto** e use o nome `aguasdovale-portal`. Desative o Analytics. O plano continua **Spark (grátis)**.
2. **Login:**
   1. No menu da esquerda, abra **Segurança** (em inglês, *Security*) e depois **Authentication**. Se o menu estiver recolhido, clique no ☰ no canto superior esquerdo. Atalho: digite "Authentication" na barra de busca do topo do console.
   2. Se aparecer um botão **Vamos começar** (*Get started*), clique nele.
   3. Abra a aba **Método de login** (*Sign-in method*).
   4. Clique em **Google**, ative a chave, escolha o seu e-mail de suporte e clique em **Salvar**.
   5. Clique em **Adicionar novo provedor**, depois em **E-mail/senha**. Ative só a primeira chave e clique em **Salvar**.
3. **Banco:**
   1. No menu da esquerda, abra **Bancos de dados e armazenamento** (*Databases & Storage*) e depois **Firestore**. Atalho: digite "Firestore" na busca do topo.
   2. Clique em **Criar banco de dados**.
   3. Se perguntar a edição, escolha **Standard**.
   4. Escolha o local `southamerica-east1 (São Paulo)`. Ele não pode ser trocado depois.
   5. Escolha o **modo de produção**, mesmo com o console recomendando o modo de teste. O modo de teste deixa qualquer pessoa ler e apagar os dados; a proteção do portal entra no `firebase deploy`.
   6. Clique em **Criar**.
4. **App web:** abra **Configurações do projeto** (ícone de engrenagem), desça até **Seus apps** e clique no ícone `</>`. Registre o app sem Hosting e copie o bloco `firebaseConfig`. Cole no Claude ou em `public/firebase-config.js`.
5. **Publicar pelo navegador (sem instalar nada):**
   1. Abra shell.cloud.google.com com o mesmo Gmail.
   2. Baixe o código: clone este repositório no Cloud Shell (ou use **Upload** com uma pasta `portal-corretores` gerada por você a partir deste diretório; o `.zip` não é mais versionado).
   3. Rode, uma linha por vez:
      ```
      git clone https://github.com/rroquen23-sudo/vibe-coding-toolkit && cd vibe-coding-toolkit/apps/portal-corretores
      firebase login --no-localhost
      firebase use --add
      firebase deploy
      ```
   4. Em `firebase use --add`, escolha `aguasdovale-portal`. Quando pedir um apelido, digite `default`.
6. **Virar admin:**
   1. Abra `https://aguasdovale-portal.web.app` e crie a sua conta.
   2. No Console, vá em **Firestore** e abra `users` e depois o seu documento.
   3. Mude `role` para `admin` e `ativo` para `true` (tipo boolean).
   4. Recarregue o site.
7. **Primeiro uso:**
   1. Na aba Admin, clique em **Criar empreendimentos padrão**.
   2. Confira as regras do Paraíso Prime.
   3. Importe os lotes.
   4. Aprove os corretores.

Para atualizar o site depois, rode `firebase deploy` de novo no Cloud Shell.

## Testes

```
node --test *.test.mjs
```

Testes das regras de acesso (`firestore.rules`), com o emulador do Firestore (precisa de Java e Node):

```
cd rules-tests && npm install && npm test
```

Cobrem pendente, corretor, equipe e admin: corretor não lê dado alheio nem o CRM, equipe não lê `users` (só o `diretorio` reduzido), só o admin altera preços e aprova vendas.

## App Check (proteção contra uso fora do portal)

O código já está pronto e fica **desligado** até a chave ser preenchida. Passos no Console (uma vez, cerca de 10 min):

1. Abra [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin) com o mesmo Gmail do Firebase, clique em **+** (criar) e escolha **reCAPTCHA v3** (Score based). Em domínios, adicione `aguasdovale-portal.web.app` e `aguasdovale-portal.firebaseapp.com`. Copie a **chave do site** (pública) e a **chave secreta**.
2. Console Firebase, projeto **aguasdovale-portal** > **App Check** > aba **Apps** > o app web do portal > **reCAPTCHA** > cole a **chave secreta** e salve.
3. Envie só a **chave do site** (pública) para o Claude colocar em `appCheckSiteKey` em `public/firebase-config.js`, ou cole você mesmo, e faça o deploy. **A chave secreta nunca vai para o código, para o repositório nem para o chat**: ela fica só no Console do Firebase.
4. Em App Check > **APIs** > Cloud Firestore, acompanhe as **métricas** por alguns dias: as requisições devem aparecer como "verificadas".
5. Só depois de tudo verificado, clique em **Aplicar** (enforce) no Firestore. Antes disso nada é bloqueado.

Cada empreendimento tem o próprio arquivo (`dados/tabela-<empreendimento>.enc.json`): `node tools/cifrar-tabela.mjs tabela.tsv "dd/mm/aaaa" aguas-do-vale`. Não carregue preços do Águas do Vale antes da trava de acesso por empreendimento.

O importador (`tools/importar-tabela.mjs`) usa conta de serviço e não passa pelo App Check.

## Privacidade (LGPD)

- `users` (e-mail, telefone, CRECI): só o titular e o admin leem.
- `diretorio`: nome, telefone de contato do corretor (o mesmo cadastrado por ele; usado no botão "Enviar ao corretor" do CRM), papel e status. Sem e-mail, CRECI ou parcerias. Leitura pela equipe, escrita só pelo admin. É sincronizado ao abrir a aba Admin e ao aprovar, trocar papel ou desativar alguém.
- **Atenção: o merge na `main` publica hosting e `firestore.rules` em produção** (workflow `deploy-portal-corretores.yml`); o preview do PR usa só hosting e o banco de produção, ainda com as regras antigas. A coleção `diretorio` só aceita gravação sob as regras novas, então ela é populada logo após o merge: o admin abre a aba **Admin** (a sincronização é automática). Alternativa sem janela: criar os documentos `diretorio/{uid}` à mão no Console (campos `nome`, `telefone`, `role`, `ativo`) antes de mergear.
- Enquanto o `diretorio` estiver vazio, a equipe interna vê a lista de corretores vazia no CRM (sem perda de dados e sem acesso indevido). O admin não é afetado: no CRM ele lê `users` direto.

## Metragem descritiva dos lotes

- Exibida como `450 m² (25x18m)` (lados opostos até 3% diferentes: média, ex.: `493,11 m² (25x19,73m)`; acima de 3% o lote é irregular e mostra os 4 lados na ordem frente / fundo / lat. esquerda / lat. direita, ex.: `irregular: 27,48 / 32,54 / 27,23 / 27m`) na tabela, cartão, modal do lote, simulação, texto e imagem da proposta. Sem medidas cadastradas, mostra só a área (nunca inventa). Nota jurídica na proposta/modal: "Medidas conforme planta geral aprovada; prevalecem as da matrícula/memorial descritivo."
- Fonte: `dados/medidas-paraiso-prime.json`, gerado por `node tools/gerar-medidas.mjs` a partir da leitura da planta geral (410 lotes). A soma das áreas de cada quadra é conferida com a tabela da planta, e cada lote por lados × área (tolerância 0,3%). Lotes que não fecham ficam com `revisar: true` e **não são gravados**.
- Gravação: `tools/aplicar-medidas.mjs` (simulação na PR, real no merge para `main` quando o JSON muda). Só escreve `frente/fundo/latEsq/latDir` (e a `area`, apenas quando o cadastro está com área zero), só em lotes validados cuja área cadastrada confere com a planta (1%); não toca preço, status nem reserva.
- Ajuste manual: admin edita as 4 medidas em "Editar lote" (vazio = sem medida).
- Decisão: as medidas entram **pelo JSON** (`tools/aplicar-medidas.mjs`), não pelo importador de planilha (que segue só com quadra;lote;área;preço;status e não apaga as medidas). Tolerâncias: a validação manda para revisão acima de 0,3% (lados × área); a gravação exige área do cadastro dentro de 1% da planta.
- Lotes em revisão (motivo gravado em cada lote do JSON, campo `motivo`): Q-A L1–L3 (decisão do Roque em 11/12: gravar as medidas dos 3 lotes; aviso interno no JSON, nunca exibido ao cliente; pendência: conferir a divergência com a matrícula/memorial. Reconferência anterior: na planta em 10/12: os 3 lotes são 15 m de frente, cada um fecha com a própria área; soma 1.058,95 m² ≠ 1.315,64 da tabela, diferença de 256,69 m² fora dos lotes desenhados; falta o memorial/matrícula da Q-A). Seguem em revisão e não são gravados: Q-B L1–L3 (formato irregular; só o memorial confirma a área), Q-D8 L8 (lados dão 615,63 m², planta diz 612,63). Conferência por amostra: `dados/conferencia-amostra-medidas.md`.
- Antes da gravação real: baixar o backup em Admin > Backup e auditoria (inclui `lotes`) e conferir a contagem de lotes.

## Origem do lead

- Lista atual: Instagram (orgânico), Instagram (tráfego pago), OLX, Indicação, Site, Outros. Valores antigos (Instagram, Orgânico, Tráfego pago) são convertidos na tela e nas importações por `origemAtual` (`public/crm.js`), então nada se perde mesmo antes da migração.
- Migração dos dados: `tools/migrar-origens.mjs` (simulação na PR, real no merge para `main` quando `dados/migracoes/origens-2026-12-11.json` muda). Só altera o campo `origem` dos leads com valor antigo, troca a lista padrão antiga em `config/crm` pela nova e confere as contagens antes/depois. Lista personalizada pelo Admin não é sobrescrita.
