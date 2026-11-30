# Cuidados da Vó: como colocar no ar

App instalável (PWA) para registrar pressão, glicemia, remédios e insulina, compartilhado entre os cuidadores.

| Peça | O que faz | Custo |
|---|---|---|
| GitHub Pages | Hospeda o app (os arquivos desta pasta) | grátis |
| Firebase Authentication | Login por usuário e senha, sem precisar de conta Google | plano gratuito |
| Firebase Firestore | Banco de dados compartilhado, com regras que impedem cuidadores de editar registros | plano gratuito |
| Firebase Cloud Messaging | Entrega a notificação no celular | plano gratuito |
| GitHub Actions | A cada 5 minutos confere os horários e dispara a notificação | grátis em repositório público |

Tempo estimado: 30 a 40 minutos. Os limites e os nomes dos menus do Firebase podem mudar; se algo estiver diferente, procure o item equivalente.

---

## Duas senhas diferentes, não confunda

| | Chave de instalação | Código da família |
|---|---|---|
| Quem usa | só você, administrador | cada cuidador, uma única vez |
| Para que serve | impedir que um estranho vire administrador antes de você | permitir que alguém crie o próprio usuário e senha |
| Onde fica | dentro das regras do Firestore (passo 3) | no banco, criada por você no primeiro acesso (passo 8) |
| Você precisa digitar? | sim, uma vez, no primeiro acesso | não para entrar (você entra com seu usuário e senha); você só escolhe e repassa |

Depois da instalação, a chave de instalação deixa de ter uso. O código da família você pode ver e trocar quando quiser em Ajustes > Administração. Trocar o código não tira quem já tem acesso.

---

## 1. Projeto no Firebase

Entre em <https://console.firebase.google.com> e abra o projeto que você criou. Pode deixar o Google Analytics desligado.

## 2. Ligar o login por usuário e senha

1. Menu **Authentication** > **Vamos começar** > aba **Método de login**.
2. Escolha **E-mail/senha** e ative **só a primeira chave** (E-mail/senha). Não ative "Link por e-mail".
3. Salvar.

O app transforma o usuário que a pessoa digita (por exemplo `maria`) em um e-mail interno (`maria@cuidados-vo.app`). Ninguém precisa ter e-mail, e nenhuma mensagem é enviada.

## 3. Criar o banco e publicar as regras

1. Menu **Firestore Database** > **Criar banco de dados**.
2. Local: `southamerica-east1` (São Paulo). Modo: **produção**.
3. Aba **Regras**: apague o conteúdo, cole o arquivo `firestore.rules` desta pasta.
4. Na regra de `admins`, troque `TROQUE_ESTA_CHAVE` por uma chave só sua (letras e números, sem espaços). **Anote essa chave**: você vai digitá-la uma vez, no primeiro acesso de administrador. Não grave a chave verdadeira nos arquivos do projeto nem no GitHub.
5. **Publicar**.

O que as regras garantem:
- só quem tem o código da família consegue criar acesso;
- qualquer cuidador cria medições e doses, mas **só o administrador corrige ou apaga**;
- o horário de cada registro é o do servidor, então ninguém consegue escolher a data e hora;
- a mesma dose não é registrada duas vezes: se duas pessoas tocarem ao mesmo tempo, a segunda recebe o aviso de que já foi registrada.

## 4. Conectar o app ao Firebase

1. Engrenagem ao lado de "Visão geral do projeto" > **Configurações do projeto** > aba **Geral**.
2. Em **Seus aplicativos**, clique no ícone **</>** (Web). Apelido: `cuidados-vo`. Não marque Hosting.
3. Copie o bloco `firebaseConfig` e cole os valores em `firebase-config.js`.
4. Aba **Cloud Messaging** > **Certificados push da Web** > **Gerar par de chaves**. Copie a chave para `FIREBASE_VAPID_KEY` em `firebase-config.js`.

Esses valores podem ficar no GitHub. Quem protege os dados são as regras do passo 3.

## 5. Chave do robô de lembretes

1. **Configurações do projeto** > aba **Contas de serviço** > **Gerar nova chave privada**. Baixa um arquivo `.json`.
2. **Guarde esse arquivo fora desta pasta e nunca o envie ao GitHub.** Ele dá acesso total ao banco. Você vai colá-lo em um segredo do GitHub no passo 6.

## 6. GitHub

1. Crie um repositório **público** (por exemplo `cuidados-vo`). Público porque o GitHub Actions é ilimitado e gratuito só nesse caso. Não há nada secreto no código.
2. Nesta pasta, no terminal:

```powershell
git init
git add .
git commit -m "Cuidados da Vó"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/cuidados-vo.git
git push -u origin main
```

3. No GitHub: **Settings** > **Pages** > Source: **Deploy from a branch** > Branch `main`, pasta `/ (root)`. Em alguns minutos o endereço aparece: `https://SEU_USUARIO.github.io/cuidados-vo/`.

   **Endereço próprio (o que está em uso neste projeto):** se o seu `SEU_USUARIO.github.io` já usa um domínio próprio, o GitHub serve todos os projetos nesse domínio, misturados com o site pessoal. Para isolar o app, use um subdomínio:
   - No DNS do domínio (aqui, Registro.br > Editar zona), crie um `CNAME` chamado `cuidados` apontando para `SEU_USUARIO.github.io`.
   - No GitHub: **Settings** > **Pages** > **Custom domain**: `cuidados.caiopimenta.art.br`. Quando o certificado sair, ligue **Enforce HTTPS**.
   - O endereço do app passa a ser `https://cuidados.caiopimenta.art.br`.
4. **Settings** > **Secrets and variables** > **Actions** > **New repository secret**. Nome: `FIREBASE_SERVICE_ACCOUNT`. Valor: o conteúdo inteiro do `.json` do passo 5.
5. Aba **Actions**: se pedir, habilite os workflows. Abra **Lembretes de remédio** > **Run workflow** para testar. Deve terminar em verde e escrever "Nada a avisar."

## 7. Autorizar o endereço no Firebase

**Authentication** > aba **Configurações** > **Domínios autorizados** > **Adicionar domínio**: o domínio em que o app fica (`SEU_USUARIO.github.io` ou, neste projeto, `cuidados.caiopimenta.art.br`). Para entrar com usuário e senha isso normalmente não é obrigatório, mas deixa tudo em ordem se algum dia o app usar outro tipo de login.

## 8. Primeiro acesso do administrador (você)

1. Abra o endereço do app (`https://cuidados.caiopimenta.art.br`) no celular.
2. Toque em **Sou o administrador e vou instalar o app**.
3. Preencha: a chave de instalação do passo 3, o nome da paciente, seu nome, usuário e senha, e o **código da família** que você escolheu para os cuidadores.
4. Pronto. Isso só funciona uma vez. Depois que o banco tem a configuração, ninguém mais consegue se tornar administrador.

## 9. Convidar os cuidadores

Envie o endereço e o código da família. Cada pessoa abre o app, toca em **Primeiro acesso**, escolhe nome, usuário e senha. Para tirar o acesso de alguém: **seu nome no topo** > Ajustes > Administração > **Remover acesso**.

Se alguém esquecer a senha: remova o acesso dessa pessoa e peça para criar outro usuário. Se quiser reaproveitar o mesmo usuário, apague-o antes em **Authentication > Usuários** no Firebase.

## 10. Notificações

São notificações comuns do celular, sem alarme do app. O som e a vibração são os do próprio aparelho, e cada pessoa ajusta isso nas configurações de notificação do celular. Quem não quiser receber toca no seu nome no topo > **Desligar avisos neste aparelho**. Isso vale só para aquele aparelho e não afeta os outros cuidadores.

- **Android (Chrome):** abra o app, toque no seu nome no topo > **Ativar avisos de remédio** e aceite. Para instalar: menu do Chrome > **Instalar app**.
- **iPhone:** precisa de iOS 16.4 ou mais novo, e o Safari. Toque em **Compartilhar** > **Adicionar à Tela de Início**. Abra o app **pelo ícone novo** (não pelo Safari), toque no seu nome > **Ativar avisos de remédio** e aceite. Sem instalar, o iPhone não recebe aviso.
- Teste: cadastre um remédio com horário daqui a uns 10 minutos e aguarde. O aviso vem do robô do GitHub, então pode atrasar.

## Importar o histórico de medições (só administrador)

Para trazer medições antigas de uma planilha: **seu nome no topo** > Ajustes > Administração > **Importar histórico de medições**.

- Copie as linhas da planilha (com o cabeçalho) e cole no campo, ou escolha um arquivo `.csv`/`.txt`.
- Colunas aceitas, em qualquer ordem: **Data**, **Hora**, **Máxima** e **Mínima** (ou **PA** como `120/80`), **Pulso**, **Glicemia**, **Momento** (jejum, antes, depois, ao deitar) e **Observação**. Também vale uma coluna **Data e hora** e uma coluna **Período** (manhã, tarde, noite) no lugar da hora.
- O app mostra uma prévia: quantas linhas estão prontas e quais têm problema, com o número da linha. Só importa depois que você tocar em **Importar**.
- Importar de novo a mesma tabela não duplica: o registro com a mesma data e hora é atualizado.
- Os registros importados aparecem como "histórico importado". O app mostra ao vivo só os últimos 60 dias; na aba Histórico, o botão **Carregar histórico mais antigo** busca mais 6 meses a cada toque. O relatório para o médico já inclui qualquer período.
- **Nunca coloque a planilha na pasta do projeto fora de `dados/`**: o repositório é público. As pastas `dados/` e os arquivos `.csv`/`.xlsx` já estão no `.gitignore`.
- Este recurso exige as regras do Firestore atualizadas (a função `validImport` do `firestore.rules`).

## Estoque de remédios e fraldas

Aba **Estoque**. Mostra quanto ainda tem em casa, para quantos dias dá e quando é hora de comprar.

- **Remédios:** a quantidade é informada no próprio cadastro (ou em **Informar estoque**). A partir daí, **cada dose registrada desconta sozinha** (1 comprimido por dose, ou o valor que você informar, como 0,5; a insulina é controlada por frasco, veja a versão 6). Se duas pessoas registrarem a mesma dose ao mesmo tempo, só uma desconta.
- **Fraldas e outros itens** (lencinhos, luvas…): **Adicionar fraldas** ou **Outro item**. Use **Usei 1** a cada troca, **Chegou mais** quando comprar (pode informar em pacotes) e **Contei** para corrigir a quantidade depois de conferir a prateleira.
- **Quando comprar:** o app divide o que tem pelo uso diário. Para remédio, o uso vem dos horários cadastrados (na insulina "conforme a glicemia", da média dos últimos 14 dias). Para fraldas, vem do que foi anotado nos últimos 14 dias, ou do "uso por dia" que você informar. O aviso **Hora de comprar** aparece na tela Hoje e um número na aba Estoque quando faltarem poucos dias (padrão: 7; dá para mudar em **Configurar**). Remédio com data final que já está coberto pelo estoque não gera aviso.
- **Contagem:** como o desconto é calculado, vale **Contei** de vez em quando. Se a conta ficar negativa, o app avisa que faltou registrar uma compra.
- Qualquer cuidador mexe no estoque. Só o administrador apaga itens e corrige ou apaga as movimentações. Ao apagar um registro, o administrador pode devolver ao estoque o que ele descontou (registros feitos antes da versão 6 não guardam essa informação: use **Contei**).
- Este recurso exige as regras do Firestore atualizadas (`meds`, `supplies` e `stockLog` no `firestore.rules`). Não há aviso por notificação de celular: o aviso de compra aparece dentro do app.

## Doses, histórico e relatório (versão 4)

- **Dose antes do horário:** o horário cadastrado é o ideal, mas o botão **Já dei** (ou **Aplicar**) fica liberado o dia todo. Fica registrada a hora em que a dose foi dada, e o aviso daquele horário não é mais enviado. Com mais de 1 h 30 de antecedência o app pede uma confirmação ("Ainda é cedo"). Os horários do começo de amanhã aparecem 2 horas antes, e os de ontem à noite sem registro continuam na tela por 4 horas.
- **Histórico:** abre nos últimos **3 dias**, com o horário e o valor de cada aferição. Toque em um horário para ver os detalhes. Use **‹ Antes**, **Depois ›** ou a data para ver outros dias. Há também 7, 30, 90 dias e Tudo.
- **Relatório:** o conteúdo aparece na tela para o período escolhido. **Baixar PDF** e **Planilha** são opcionais.
- A versão instalada aparece no fim de **seu nome no topo** > Ajustes. Para atualizar, feche o app e abra de novo.

## Marcar pela aba Remédios e código de barras (versão 5)

- **Aba Remédios:** toque no horário do remédio para marcar que foi dado. O primeiro toque pede confirmação e o segundo registra; na insulina abre a aplicação. A tela Hoje continua funcionando como antes.
- **Código de barras:** aba **Estoque** > **Ler código de barras**. Na primeira vez de cada código, escolha de que item ele é (ou crie um item novo) e informe quantas unidades vêm na embalagem. Depois o app reconhece sozinho e só pergunta quantas embalagens chegaram.
- O código de barras não traz o nome do produto: a ligação é feita uma vez por vocês. Remédio novo precisa ser cadastrado antes, na aba Remédios.
- A câmera precisa de permissão. Se não abrir, use **Ler de uma foto** ou digite os números.
- Exige a regra `barcodes` do `firestore.rules` publicada. Sem ela, o botão não aparece.

## Frascos de insulina e material automático (versão 6)

**Antes de usar:** publique as regras atualizadas do `firestore.rules` (a parte `meds` mudou). Sem elas, os cuidadores não conseguem registrar a dose de uma insulina organizada por frascos.

### Começo (uma vez só)

1. Aba **Estoque**: em cada insulina já cadastrada, toque em **Informar estoque** (ou **Configurar**) para **Organizar por frascos**. Informe as UI de cada frasco, as unidades do teste da caneta (padrão 3), os **dias de uso depois de aberto** conforme a bula ou o farmacêutico, o frasco que está na caneta (data de abertura e quanto resta) e os fechados com a validade.
2. Em **Material que sai sozinho**, cadastre **tiras**, **lancetas** e **agulhas** com a quantidade que há em casa. Se algum já estava cadastrado, abra **Configurar** e escolha **Descontar sozinho**.

### No dia a dia

- **Aplicou insulina:** saem do frasco a dose e o teste da caneta. A agulha sai só na **primeira aplicação do dia de cada insulina**; se trocaram a agulha, marque 1. Histórico e relatório mostram apenas a dose aplicada.
- **Mediu a glicose:** saem 1 tira e 1 lanceta. Dá para mudar a quantidade na própria tela, se usaram mais.
- **Trocou o frasco:** toque em **Troquei o frasco** (ou marque a opção na tela da aplicação). O app dá baixa na sobra do anterior, pega por padrão o que vence primeiro e calcula até quando usar.
- **Chegaram frascos:** informe a quantidade e a validade (mês e ano; o dia só se vier na embalagem).
- **Ajustar:** corrige o que resta na caneta e os frascos fechados. Zere a quantidade para tirar um lote vencido ou descartado.
- **Avisos:** a tela Hoje avisa quando o frasco em uso passa do prazo, está no fim ou há frasco fechado vencido. O estoque também avisa se algum vai vencer antes de ser usado. Os avisos não impedem o registro da dose.
- A quantidade no frasco é uma **conta**, não uma medida: confira de vez em quando na escala da caneta.
- Fraldas e outros itens continuam sendo anotados à mão.

## Um cadastro só e etiqueta de cor (versão 7)

- **Adicionar remédio** (aba Remédios ou Estoque) pede tudo de uma vez: dose, horários e **quanto tem em casa**. Ele já aparece nas duas abas e cada dose registrada desconta sozinha.
- Remédio cadastrado antes sem quantidade: toque em **Informar estoque**.
- Remédio que tinha sido anotado como item comum: aba Estoque > **Configurar** no item > **Este item é um remédio**. A quantidade passa para o remédio e o item some da lista.
- Código de barras novo de um remédio: escolha **Um remédio novo** e preencha o mesmo cadastro.
- **Etiqueta de cor da insulina:** verde ou laranja, escolhida no cadastro e obrigatória. Aparece na tela Hoje, nos Remédios, no Estoque, no Histórico e no alto da tela de aplicação. Cole uma etiqueta da mesma cor na caneta. Em insulina já cadastrada, o administrador escolhe em **Corrigir ou encerrar**.

## Remédio só quando precisar (versão 8)

- No cadastro de um remédio que não é insulina, em **Quando dar**, escolha **Só quando precisar**. Ele não tem horário nem aviso no celular.
- Para registrar: tela Hoje, bloco **Quando precisar**, ou o botão **Registrar dose** na aba Remédios. A tela mostra quando foi a última dose e quem deu; o motivo é opcional e aparece no relatório.
- Com estoque informado, informe quanto foi dado. O aviso de compra é por **doses restantes** (padrão: 5).
- Para mudar um remédio já cadastrado, o administrador usa **Corrigir ou encerrar**.

## 11. Pontos de atenção

- **Atraso dos avisos:** o agendador do GitHub roda "a cada 5 minutos", mas costuma atrasar de 5 a 15 minutos, e às vezes mais. O aviso de remédio atrasado é reenviado 30 minutos depois, se ainda não houver registro.
- **Repositório parado:** o GitHub pausa agendamentos de repositórios públicos sem nenhuma atividade por 60 dias. Se os avisos pararem, faça qualquer commit ou reative o workflow na aba Actions.
- **Fuso horário:** o robô usa o fuso do aparelho do administrador na instalação. Para mudar, edite `config/app` > `tz` no Firestore (por exemplo `America/Cuiaba`).
- **Backup:** o plano gratuito não faz exportação automática do banco. Gere a **planilha** na aba Relatório de vez em quando.
- **Privacidade:** o site é público, mas os dados só abrem para quem tem usuário aprovado. Mesmo assim, são dados de saúde: use senhas fortes.

## Testar no computador, sem Firebase

```powershell
node tools/servir.mjs
```

Abra <http://localhost:5173/__mock> para ver o app com dados de exemplo em memória. A lógica dos horários do robô tem testes:

```powershell
node tools/teste-estoque.mjs
node tools/teste-leitor.mjs
cd lembretes
node teste.mjs
```
