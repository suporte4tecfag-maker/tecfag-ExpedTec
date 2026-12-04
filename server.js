import express from 'express';
import cookieParser from 'cookie-parser';
import QRCode from 'qrcode';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pastaDados = path.join(__dirname, 'data');
fs.mkdirSync(pastaDados, { recursive: true });
const db = new DatabaseSync(path.join(pastaDados, 'tecfag.db'));

db.exec(`
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  usuario TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL DEFAULT 'operacao',
  permissoes TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'ativo',
  ultimo_acesso TEXT
);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL,
  expira_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT NOT NULL UNIQUE,
  cliente TEXT NOT NULL,
  cnpj TEXT,
  valor REAL NOT NULL DEFAULT 0,
  volumes INTEGER NOT NULL DEFAULT 1,
  data_faturamento TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pronto'
);

CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  nota_id INTEGER NOT NULL,
  emitido_por INTEGER,
  emitido_em TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  expira_em TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ativo',
  usado_em TEXT
);

CREATE TABLE IF NOT EXISTS retiradas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id INTEGER NOT NULL,
  nota_id INTEGER NOT NULL,
  tipo_retirante TEXT NOT NULL,
  nome_retirante TEXT NOT NULL,
  documento TEXT NOT NULL,
  placa TEXT,
  foto_documento TEXT,
  foto_veiculo TEXT,
  registrado_por INTEGER,
  registrado_em TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  baixa_next TEXT NOT NULL DEFAULT 'pendente'
);

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  data_hora TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  usuario_id INTEGER,
  usuario TEXT,
  acao TEXT NOT NULL,
  entidade TEXT,
  entidade_id TEXT,
  detalhe TEXT,
  dispositivo TEXT,
  resultado TEXT NOT NULL DEFAULT 'sucesso'
);

CREATE TABLE IF NOT EXISTS configuracoes (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
`);

const PERFIS = {
  admin: ['operacao.retirada', 'faturamento.visualizar', 'faturamento.gerar_qr', 'tokens.visualizar', 'tokens.revogar', 'auditoria.visualizar', 'admin.usuarios', 'admin.config'],
  operacao: ['operacao.retirada', 'tokens.visualizar'],
  faturamento: ['faturamento.visualizar', 'faturamento.gerar_qr', 'tokens.visualizar'],
  auditor: ['auditoria.visualizar', 'tokens.visualizar']
};

const PERMISSOES_VALIDAS = [
  'operacao.retirada',
  'faturamento.visualizar',
  'faturamento.gerar_qr',
  'tokens.visualizar',
  'tokens.revogar',
  'auditoria.visualizar',
  'admin.usuarios',
  'admin.config'
];

const SENHA_PADRAO = 'Tecfag@123';
const SENHA_MINIMO = 8;

function limparPermissoes(lista, perfil) {
  const validas = Array.isArray(lista) ? lista.filter((p) => PERMISSOES_VALIDAS.includes(p)) : [];
  if (validas.length) return Array.from(new Set(validas));
  return PERFIS[perfil] || PERFIS.operacao;
}

function senhaTemporaria() {
  return SENHA_PADRAO;
}

function conferirForcaSenha(senha) {
  const s = String(senha || '');
  if (s.length < SENHA_MINIMO) return 'A senha precisa ter ao menos ' + SENHA_MINIMO + ' caracteres.';
  if (s !== s.trim()) return 'A senha não pode começar nem terminar com espaço.';
  return null;
}

function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(senha, salt, 64).toString('hex');
}

function conferirSenha(senha, guardado) {
  const partes = String(guardado || '').split(':');
  if (!partes[0] || !partes[1]) return false;
  const teste = crypto.scryptSync(senha, partes[0], 64);
  const original = Buffer.from(partes[1], 'hex');
  return original.length === teste.length && crypto.timingSafeEqual(original, teste);
}

function semSenha(u) {
  if (!u) return null;
  const copia = { ...u };
  delete copia.senha_hash;
  copia.permissoes = JSON.parse(copia.permissoes || '[]');
  return copia;
}

function auditar(op) {
  const req = op.req;
  const u = op.usuario || (req && req.usuario) || null;
  db.prepare('INSERT INTO auditoria (usuario_id, usuario, acao, entidade, entidade_id, detalhe, dispositivo, resultado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(u ? u.id : null, u ? u.usuario : null, op.acao, op.entidade || null,
         op.entidadeId != null ? String(op.entidadeId) : null, op.detalhe || null,
         String((req && req.headers['user-agent']) || '').slice(0, 120), op.resultado || 'sucesso');
}

db.prepare("INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES ('validade_dias', '7')").run();

const insUsuario = db.prepare('INSERT OR IGNORE INTO usuarios (nome, usuario, email, senha_hash, perfil, permissoes) VALUES (?, ?, ?, ?, ?, ?)');
[['Administrador', 'admin', 'admin@tecfag.com.br', 'admin123', 'admin'],
 ['Expedição', 'expedicao', 'expedicao@tecfag.com.br', 'expedicao123', 'operacao'],
 ['Faturamento', 'faturamento', 'faturamento@tecfag.com.br', 'faturamento123', 'faturamento'],
 ['Auditoria', 'auditoria', 'auditoria@tecfag.com.br', 'auditoria123', 'auditor']]
  .forEach((u) => insUsuario.run(u[0], u[1], u[2], hashSenha(u[3]), u[4], JSON.stringify(PERFIS[u[4]])));

const insNota = db.prepare('INSERT OR IGNORE INTO notas (numero, cliente, cnpj, valor, volumes, data_faturamento, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
const diasAtras = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
[['NF-e 000123', 'Construtora Horizonte Ltda.', '12.345.678/0001-90', 4850, 3],
 ['NF-e 000124', 'Agro Vale Verde S.A.', '98.765.432/0001-10', 12780.5, 7],
 ['NF-e 000125', 'Metalúrgica Bauru Ltda.', '45.678.912/0001-34', 2390, 2]]
  .forEach((n, i) => insNota.run(n[0], n[1], n[2], n[3], n[4], diasAtras(3 - i), 'pronto'));

const app = express();
app.use(express.json({ limit: '12mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

app.use((req, _res, next) => {
  const t = req.cookies && req.cookies.sessao;
  if (!t) { req.usuario = null; return next(); }
  const linha = db.prepare('SELECT u.* FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ? AND s.expira_em > ?')
    .get(t, new Date().toISOString());
  req.usuario = linha ? semSenha(linha) : null;
  next();
});

const logado = (req, res, next) =>
  req.usuario ? next() : res.status(401).json({ erro: 'Sessão expirada. Faça login novamente.' });

const pode = (...necessarias) => (req, res, next) => {
  if (!req.usuario) return res.status(401).json({ erro: 'Sessão expirada.' });
  if (!necessarias.every((p) => req.usuario.permissoes.includes(p))) {
    return res.status(403).json({ erro: 'Acesso restrito. Procure o responsável pelo acesso.' });
  }
  next();
};

app.post('/api/auth/login', (req, res) => {
  const { usuario, senha } = req.body || {};
  if (!usuario || !senha) return res.status(400).json({ erro: 'Informe usuário e senha.' });

  const u = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(String(usuario).trim().toLowerCase());
  if (!u || !conferirSenha(senha, u.senha_hash)) {
    auditar({ req, acao: 'login_falha', entidade: 'usuario', entidadeId: usuario, resultado: 'falha' });
    return res.status(401).json({ erro: 'Usuário ou senha inválidos.' });
  }
  if (u.status !== 'ativo') return res.status(403).json({ erro: 'Usuário inativo.' });

  const token = crypto.randomBytes(32).toString('hex');
  const horas = 8;
  db.prepare('INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?, ?, ?)')
    .run(token, u.id, new Date(Date.now() + horas * 3600000).toISOString());
  db.prepare("UPDATE usuarios SET ultimo_acesso = datetime('now','localtime') WHERE id = ?").run(u.id);

  res.cookie('sessao', token, { httpOnly: true, sameSite: 'lax', maxAge: horas * 3600000 });
  auditar({ req, usuario: semSenha(u), acao: 'login', entidade: 'usuario', entidadeId: u.id });
  res.json({ usuario: semSenha(u) });
});

app.post('/api/auth/logout', (req, res) => {
  db.prepare('DELETE FROM sessoes WHERE token = ?').run((req.cookies && req.cookies.sessao) || '');
  res.clearCookie('sessao');
  res.json({ ok: true });
});

app.get('/api/auth/me', logado, (req, res) => res.json({ usuario: req.usuario }));

app.get('/api/notas', pode('faturamento.visualizar'), (req, res) =>
  res.json(db.prepare('SELECT * FROM notas ORDER BY data_faturamento DESC').all()));

app.get('/api/notas/resumo', pode('faturamento.visualizar'), (req, res) => {
  const prontas = db.prepare("SELECT COUNT(*) AS q, COALESCE(SUM(valor),0) AS v FROM notas WHERE status = 'pronto'").get();
  const ativos = db.prepare("SELECT COUNT(*) AS q FROM tokens WHERE status = 'ativo' AND expira_em > ?").get(new Date().toISOString());
  const usados = db.prepare("SELECT COUNT(*) AS q FROM tokens WHERE status = 'usado'").get();
  res.json({ nfsProntas: Number(prontas.q), valorPronto: Number(prontas.v), tokensAtivos: Number(ativos.q), tokensUsados: Number(usados.q) });
});

app.post('/api/notas/:id/token', pode('faturamento.gerar_qr'), async (req, res) => {
  const nota = db.prepare('SELECT * FROM notas WHERE id = ?').get(req.params.id);
  if (!nota) return res.status(404).json({ erro: 'NF não encontrada.' });
  if (nota.status !== 'pronto') return res.status(400).json({ erro: 'Só é possível gerar QR para NF pronta para retirada.' });

  const cfg = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'validade_dias'").get();
  const dias = Number((cfg && cfg.valor) || 7);
  const token = 'tk_' + crypto.randomBytes(16).toString('base64url').slice(0, 21);
  const expira = new Date(Date.now() + dias * 86400000).toISOString();

  db.prepare('INSERT INTO tokens (token, nota_id, emitido_por, expira_em) VALUES (?, ?, ?, ?)')
    .run(token, nota.id, req.usuario.id, expira);
  auditar({ req, acao: 'gerar_token', entidade: 'nota', entidadeId: nota.numero, detalhe: token });

  const qr = await QRCode.toDataURL(token, { margin: 1, width: 320 });
  res.json({ token, qr, validadeDias: dias, nota });
});

app.get('/api/tokens', pode('tokens.visualizar'), (req, res) => {
  const agora = new Date().toISOString();
  const lista = db.prepare('SELECT t.*, n.numero AS nota, n.cliente, (SELECT r.nome_retirante FROM retiradas r WHERE r.token_id = t.id) AS usado_por FROM tokens t JOIN notas n ON n.id = t.nota_id ORDER BY t.id DESC').all();
  res.json(lista.map((t) => ({ ...t, status: t.status === 'ativo' && t.expira_em <= agora ? 'expirado' : t.status })));
});

app.post('/api/tokens/:id/revogar', pode('tokens.revogar'), (req, res) => {
  const t = db.prepare('SELECT * FROM tokens WHERE id = ?').get(req.params.id);
  if (!t) return res.status(404).json({ erro: 'Token não encontrado.' });
  if (t.status !== 'ativo') return res.status(400).json({ erro: 'Só é possível revogar token ativo.' });
  db.prepare("UPDATE tokens SET status = 'revogado' WHERE id = ?").run(t.id);
  auditar({ req, acao: 'revogar_token', entidade: 'token', entidadeId: t.token });
  res.json({ ok: true });
});

function conferirToken(valor) {
  const t = db.prepare('SELECT t.*, n.numero, n.cliente, n.valor, n.volumes, n.data_faturamento, n.status AS status_nota FROM tokens t JOIN notas n ON n.id = t.nota_id WHERE t.token = ?')
    .get(String(valor || '').trim());
  if (!t) return { erro: 'Token não encontrado.', status: 404 };
  if (t.status === 'usado') return { erro: 'Este QR code já foi utilizado.', status: 409 };
  if (t.status === 'revogado') return { erro: 'Este QR code foi revogado.', status: 409 };
  if (t.expira_em <= new Date().toISOString()) return { erro: 'Este QR code está expirado.', status: 409 };
  if (t.status_nota !== 'pronto') return { erro: 'Esta NF não está mais disponível para retirada.', status: 409 };
  return { token: t };
}

app.get('/api/retiradas/validar/:token', pode('operacao.retirada'), (req, res) => {
  const check = conferirToken(req.params.token);
  if (check.erro) return res.status(check.status).json({ erro: check.erro });
  const t = check.token;
  res.json({ nota: { numero: t.numero, cliente: t.cliente, valor: t.valor, volumes: t.volumes, dataFaturamento: t.data_faturamento, status: 'Pronto para retirada' } });
});

app.post('/api/retiradas', pode('operacao.retirada'), (req, res) => {
  const c = req.body || {};
  if (!c.nomeRetirante || !c.documento) return res.status(400).json({ erro: 'Informe o nome e o documento do retirante.' });
  if (!c.fotoDocumento || !c.fotoVeiculo) return res.status(400).json({ erro: 'Foto do documento e do veículo são obrigatórias.' });

  const check = conferirToken(c.token);
  if (check.erro) return res.status(check.status).json({ erro: check.erro });
  const t = check.token;

  db.exec('BEGIN');
  try {
    const up = db.prepare("UPDATE tokens SET status = 'usado', usado_em = datetime('now','localtime') WHERE id = ? AND status = 'ativo'").run(t.id);
    if (Number(up.changes) !== 1) throw new Error('Token já utilizado.');

    const info = db.prepare('INSERT INTO retiradas (token_id, nota_id, tipo_retirante, nome_retirante, documento, placa, foto_documento, foto_veiculo, registrado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(t.id, t.nota_id, c.tipoRetirante || 'transportadora', String(c.nomeRetirante).trim(),
           String(c.documento).trim(), String(c.placa || '').trim().toUpperCase(),
           c.fotoDocumento, c.fotoVeiculo, req.usuario.id);

    db.prepare("UPDATE notas SET status = 'retirado' WHERE id = ?").run(t.nota_id);
    db.exec('COMMIT');

    auditar({ req, acao: 'registrar_retirada', entidade: 'nota', entidadeId: t.numero, detalhe: t.token });
    res.status(201).json({ retiradaId: Number(info.lastInsertRowid), nota: t.numero, baixaNext: 'pendente' });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    res.status(409).json({ erro: 'Não foi possível registrar a retirada. Valide o QR novamente.' });
  }
});

app.get('/api/usuarios', pode('admin.usuarios'), (req, res) =>
  res.json(db.prepare('SELECT * FROM usuarios ORDER BY nome').all().map(semSenha)));

app.post('/api/usuarios', pode('admin.usuarios'), (req, res) => {
  const c = req.body || {};
  const nome = String(c.nome || '').trim();
  const email = String(c.email || '').trim().toLowerCase();
  const login = String(c.usuario || '').trim().toLowerCase();
  const perfil = PERFIS[c.perfil] ? c.perfil : 'operacao';

  if (!nome || !email || !login) return res.status(400).json({ erro: 'Nome, e-mail e usuário são obrigatórios.' });
  if (login.length < 4 || login.includes(' ')) return res.status(400).json({ erro: 'Usuário inválido: mínimo 4 caracteres, sem espaços.' });

  const pedida = String(c.senha || '');
  const problema = pedida ? conferirForcaSenha(pedida) : null;
  if (problema) return res.status(400).json({ erro: problema });

  const senha = pedida || senhaTemporaria();
  const permissoes = limparPermissoes(c.permissoes, perfil);

  try {
    const info = db.prepare('INSERT INTO usuarios (nome, usuario, email, senha_hash, perfil, permissoes) VALUES (?, ?, ?, ?, ?, ?)')
      .run(nome, login, email, hashSenha(senha), perfil, JSON.stringify(permissoes));

    auditar({ req, acao: 'criar_usuario', entidade: 'usuario', entidadeId: login, detalhe: perfil + ' | ' + permissoes.join(',') });
    res.status(201).json({ id: Number(info.lastInsertRowid), usuario: login, senhaTemporaria: senha, senhaPadrao: !pedida, permissoes });
  } catch {
    res.status(409).json({ erro: 'Usuário ou e-mail já cadastrado.' });
  }
});

app.put('/api/usuarios/:id', pode('admin.usuarios'), (req, res) => {
  const c = req.body || {};
  const nome = String(c.nome || '').trim();
  const email = String(c.email || '').trim().toLowerCase();

  if (!nome || !email) return res.status(400).json({ erro: 'Informe nome e e-mail.' });

  const alvo = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
  if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  const perfil = PERFIS[c.perfil] ? c.perfil : alvo.perfil;
  const permissoes = limparPermissoes(c.permissoes, perfil);

  if (String(alvo.id) === String(req.usuario.id) && !permissoes.includes('admin.usuarios')) {
    return res.status(400).json({ erro: 'Você não pode remover de si mesmo a permissão de usuários.' });
  }

  try {
    db.prepare('UPDATE usuarios SET nome = ?, email = ?, perfil = ?, permissoes = ? WHERE id = ?')
      .run(nome, email, perfil, JSON.stringify(permissoes), alvo.id);
  } catch {
    return res.status(409).json({ erro: 'Este e-mail já está em uso por outro usuário.' });
  }

  auditar({ req, acao: 'editar_usuario', entidade: 'usuario', entidadeId: alvo.usuario, detalhe: perfil + ' | ' + permissoes.join(',') });
  res.json({ ok: true, usuario: semSenha(db.prepare('SELECT * FROM usuarios WHERE id = ?').get(alvo.id)) });
});

app.put('/api/usuarios/:id/senha', pode('admin.usuarios'), (req, res) => {
  const senha = String((req.body || {}).senha || '');
  const problema = conferirForcaSenha(senha);
  if (problema) return res.status(400).json({ erro: problema });

  const alvo = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
  if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  if (conferirSenha(senha, alvo.senha_hash)) {
    return res.status(400).json({ erro: 'A nova senha precisa ser diferente da atual.' });
  }

  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(hashSenha(senha), alvo.id);

  const tokenAtual = (req.cookies && req.cookies.sessao) || '';
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?').run(alvo.id, tokenAtual);

  auditar({ req, acao: 'definir_senha', entidade: 'usuario', entidadeId: alvo.usuario });
  res.json({ ok: true, senha });
});

app.post('/api/usuarios/:id/status', pode('admin.usuarios'), (req, res) => {
  const status = (req.body || {}).status;
  if (status !== 'ativo' && status !== 'inativo') return res.status(400).json({ erro: 'Status inválido.' });

  const alvo = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
  if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  if (String(alvo.id) === String(req.usuario.id)) return res.status(400).json({ erro: 'Você não pode alterar o próprio status.' });

  db.prepare('UPDATE usuarios SET status = ? WHERE id = ?').run(status, alvo.id);
  if (status === 'inativo') db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(alvo.id);

  auditar({ req, acao: 'usuario_' + status, entidade: 'usuario', entidadeId: alvo.usuario });
  res.json({ ok: true, status });
});

app.post('/api/usuarios/:id/resetar-senha', pode('admin.usuarios'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  const senha = senhaTemporaria();
  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(hashSenha(senha), u.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(u.id);

  auditar({ req, acao: 'resetar_senha', entidade: 'usuario', entidadeId: u.usuario });
  res.json({ senhaTemporaria: senha, senhaPadrao: true });
});

app.put('/api/conta/senha', logado, (req, res) => {
  const c = req.body || {};
  const atual = String(c.senhaAtual || '');
  const nova = String(c.senhaNova || '');

  if (!atual || !nova) return res.status(400).json({ erro: 'Informe a senha atual e a nova senha.' });

  const problema = conferirForcaSenha(nova);
  if (problema) return res.status(400).json({ erro: problema });

  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.usuario.id);
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  if (!conferirSenha(atual, u.senha_hash)) {
    auditar({ req, acao: 'trocar_senha', entidade: 'usuario', entidadeId: u.usuario, resultado: 'falha' });
    return res.status(400).json({ erro: 'Senha atual incorreta.' });
  }
  if (conferirSenha(nova, u.senha_hash)) {
    return res.status(400).json({ erro: 'A nova senha precisa ser diferente da atual.' });
  }

  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(hashSenha(nova), u.id);

  const tokenAtual = (req.cookies && req.cookies.sessao) || '';
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?').run(u.id, tokenAtual);

  auditar({ req, acao: 'trocar_senha', entidade: 'usuario', entidadeId: u.usuario });
  res.json({ ok: true });
});

app.get('/api/auditoria', pode('auditoria.visualizar'), (req, res) =>
  res.json(db.prepare('SELECT * FROM auditoria ORDER BY id DESC LIMIT 300').all()));

app.get('/api/config', pode('admin.config'), (req, res) => {
  const obj = {};
  db.prepare('SELECT * FROM configuracoes').all().forEach((l) => { obj[l.chave] = l.valor; });
  res.json(obj);
});

app.put('/api/config', pode('admin.config'), (req, res) => {
  const dias = Number((req.body || {}).validade_dias);
  if (!Number.isInteger(dias) || dias < 1 || dias > 30) return res.status(400).json({ erro: 'Informe um número entre 1 e 30.' });

  db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('validade_dias', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(String(dias));
  auditar({ req, acao: 'alterar_configuracao', entidade: 'configuracao', detalhe: 'validade_dias=' + dias });
  res.json({ ok: true, validade_dias: dias });
});

app.use((erro, _req, res, _next) => {
  console.error(erro);
  res.status(500).json({ erro: 'Erro interno do servidor.' });
});

const porta = 3000;
app.listen(porta, () => console.log('Tecfag Retirada QR: http://localhost:' + porta));