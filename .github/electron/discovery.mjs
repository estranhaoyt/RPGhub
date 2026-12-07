// Descoberta na rede local (como o «jogo em LAN» do Minecraft): o mestre responde a um pedido por UDP
// e o jogador vê as mesas sem escrever endereços. A resposta não leva segredos; o jogador ainda precisa do código.
import dgram from 'node:dgram';
import os from 'node:os';

export const DISCOVERY_PORT = 5178;
const ASK = 'RPG-GESTOR?';

/** Mestre: responde a quem pergunta. Devolve uma função para parar. */
export function announce(getPort) {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  socket.on('error', () => {});
  socket.on('message', (msg, rinfo) => {
    if (msg.toString() !== ASK) return;
    const reply = JSON.stringify({ app: 'rpg-gestor', port: getPort(), name: os.hostname() });
    socket.send(reply, rinfo.port, rinfo.address);
  });
  try {
    socket.bind(DISCOVERY_PORT);
  } catch {
    /* porta ocupada: a descoberta fica desligada, o endereço manual continua a funcionar */
  }
  return () => {
    try {
      socket.close();
    } catch {
      /* já fechado */
    }
  };
}

function broadcastTargets() {
  const targets = new Set(['255.255.255.255', '127.0.0.1']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const nic of list ?? []) {
      if (nic.family !== 'IPv4' || nic.internal || !nic.netmask) continue;
      const ip = nic.address.split('.').map(Number);
      const mask = nic.netmask.split('.').map(Number);
      targets.add(ip.map((b, i) => (b | (~mask[i] & 255)) & 255).join('.'));
    }
  }
  return [...targets];
}

/** Jogador: pergunta à rede e junta as respostas durante `waitMs`. */
export function discover(waitMs = 1400) {
  return new Promise((resolve) => {
    const found = new Map();
    const socket = dgram.createSocket('udp4');
    const finish = () => {
      try {
        socket.close();
      } catch {
        /* já fechado */
      }
      resolve([...found.values()]);
    };
    socket.on('error', finish);
    socket.on('message', (msg, rinfo) => {
      try {
        const data = JSON.parse(msg.toString());
        if (data.app !== 'rpg-gestor' || !Number.isInteger(data.port)) return;
        found.set(`${rinfo.address}:${data.port}`, { host: rinfo.address, port: data.port, name: String(data.name ?? '').slice(0, 60) });
      } catch {
        /* resposta que não é nossa */
      }
    });
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        for (const target of broadcastTargets()) socket.send(ASK, DISCOVERY_PORT, target, () => {});
      } catch {
        finish();
        return;
      }
      setTimeout(finish, waitMs);
    });
  });
}
