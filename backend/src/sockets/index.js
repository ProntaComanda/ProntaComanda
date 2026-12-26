const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

/**
 * RF05  - KDS recebe pedidos automaticamente (salas 'cozinha' / 'bar')
 * RF22  - Alerta de ruptura em tempo real (broadcast geral)
 * RF04  - Mapa de mesas atualizado ao vivo (sala 'mapa-mesas')
 * RF26  - Sinalização ao caixa quando mesa pede fechamento (sala 'caixa')
 * Autoatendimento - pedidos de cliente chegando/resolvidos (sala 'pedidos-cliente')
 *
 * Segurança: antes qualquer um que abrisse o socket entrava em qualquer sala
 * (inclusive 'caixa' e 'pedidos-cliente') e via dados internos da operação.
 * Agora a conexão exige a sessão (cookie JWT, o mesmo da API) e cada sala só
 * aceita os perfis que fazem sentido pra ela.
 */
const PERFIS_POR_SALA = {
  cozinha: ['cozinha', 'administrador'],
  bar: ['bar', 'administrador'],
  'mapa-mesas': ['garcom', 'caixa', 'administrador'],
  caixa: ['caixa', 'administrador'],
  'pedidos-cliente': ['garcom', 'caixa', 'administrador'],
};

// Lê um cookie do header bruto do handshake (evita depender de pacote extra).
function lerCookie(header = '', nome) {
  for (const parte of header.split(';')) {
    const [chave, ...resto] = parte.trim().split('=');
    if (chave === nome) {
      try {
        return decodeURIComponent(resto.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function buscarFuncionarioAtivoPadrao(id) {
  const { Funcionario } = require('../models'); // lazy: só carrega o model quando conectar de fato
  return Funcionario.findById(id).select('perfil ativo').lean();
}

function configurarSockets(httpServer, { buscarFuncionarioAtivo = buscarFuncionarioAtivoPadrao } = {}) {
  const io = new Server(httpServer, {
    cors: { origin: process.env.FRONTEND_URL, credentials: true },
  });

  // Barra a conexão inteira sem sessão válida (e guarda o perfil no socket).
  io.use(async (socket, next) => {
    try {
      const token =
        lerCookie(socket.handshake.headers.cookie, 'token') ||
        socket.handshake.auth?.token ||
        null;
      if (!token) return next(new Error('Não autenticado.'));

      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const funcionario = await buscarFuncionarioAtivo(payload.id);
      if (!funcionario || !funcionario.ativo) return next(new Error('Sessão inválida.'));

      socket.data.perfil = funcionario.perfil; // perfil vem do banco, não do token
      return next();
    } catch (err) {
      return next(new Error('Token inválido ou expirado.'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('entrar-sala', (sala) => {
      const permitidos = PERFIS_POR_SALA[sala];
      if (!permitidos?.includes(socket.data.perfil)) {
        logger.warn('Socket tentou entrar em sala sem permissão', { sala, perfil: socket.data.perfil });
        return;
      }
      socket.join(sala);
    });
    socket.on('sair-sala', (sala) => {
      if (typeof sala === 'string') socket.leave(sala);
    });
  });

  return io;
}

module.exports = configurarSockets;
