"use strict"

// O better-sqlite3 13 exige Node 22+; em versoes antigas o processo cai sem mensagem (segmentation fault)
const MIN_NODE_MAJOR = 22;
const nodeMajor = Number(process.versions.node.split('.')[0]);

if (nodeMajor < MIN_NODE_MAJOR) {
	console.error(`Node ${process.versions.node} não é suportado: use Node ${MIN_NODE_MAJOR} ou mais novo (recomendado: 24, veja .nvmrc).`);
	process.exit(1);
}

require('module-alias/register');

const config = require('@config');

// Os links dos e-mails/SMS usam APP_URL; sem ela, sairiam com o cabecalho Host enviado por quem fez a requisicao
if (!config.app.url) {
	console.error('APP_URL não configurada: defina a URL pública do site no .env (ex.: APP_URL=https://amigosecreto.com.br).');
	process.exit(1);
}

const app = require('@app');
const notifications = require('@services/notificationService');
const smsNotifications = require('@services/smsNotificationService');
const { closeDatabase } = require('./src/db/database');

const server = app.listen(config.app.port, () => {
	console.log(`Server running on ${config.app.port}`)
})

// Encerramento limpo (docker stop / Ctrl+C): para de aceitar conexoes, espera as filas de e-mail/SMS
// (um sorteio de 50 pessoas leva ~30s) e fecha o SQLite (checkpoint do WAL)
const SHUTDOWN_TIMEOUT_MS = 30000; // menor que o stop_grace_period do docker-compose.yml

function shutdown(signal) {
	console.log(`${signal} recebido, encerrando...`);

	const closed = new Promise(resolve => server.close(resolve));

	Promise.all([closed, notifications.idle(), smsNotifications.idle()]).finally(() => {
		closeDatabase();
		process.exit(0);
	});

	// Conexoes keep-alive ou uma fila travada podem segurar o encerramento; forca a saida
	setTimeout(() => {
		console.error('Encerramento forçado: ainda havia envios ou conexões pendentes');
		closeDatabase();
		process.exit(0);
	}, SHUTDOWN_TIMEOUT_MS).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));