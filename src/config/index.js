"use strict"

require('dotenv').config({ quiet: true });

const PORT_DEFAULT = 3333;

// Commit da versao: no Docker vem do build (APP_VERSION); em desenvolvimento, do proprio git
function currentCommit() {
	if (process.env.APP_VERSION) return process.env.APP_VERSION;
	try {
		return require('child_process').execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
	} catch {
		return 'dev';
	}
}

const config = {
	app: {
		port: process.env.PORT || PORT_DEFAULT,
		// URL publica usada nos links enviados por e-mail/SMS (ex.: https://amigosecreto.com.br)
		url: process.env.APP_URL ? process.env.APP_URL.replace(/\/+$/, '') : '',
		// Proxies confiaveis para obter o IP real (X-Forwarded-For). Padrao: nginx na mesma maquina
		trustProxy: process.env.TRUST_PROXY || 'loopback',
		// Exibida no rodape das paginas (ex.: 1.0.0+2189f11)
		version: `${require('../../package.json').version}+${currentCommit()}`,
	},
	access: {
		// Exige senha para acessar a pagina inicial e criar eventos
		enabled: process.env.ACCESS_GATE_ENABLED === 'true',
		password: process.env.ACCESS_PASSWORD || '',
		// Duracao da sessao apos o login
		sessionDays: Number(process.env.ACCESS_SESSION_DAYS) || 30,
		// Tentativas de login por IP a cada 15 minutos
		loginAttemptsPer15Min: Number(process.env.ACCESS_LOGIN_ATTEMPTS) || 10,
	},
	limits: {
		minParticipants: 3,
		maxParticipants: 50,
		maxWishlistItems: 50,
		// Criacao de eventos por IP a cada hora
		eventsPerHour: Number(process.env.RATE_LIMIT_EVENTS_PER_HOUR) || 10,
		// Requisicoes a API por IP a cada 15 minutos
		apiRequestsPer15Min: Number(process.env.RATE_LIMIT_API_PER_15MIN) || 300,
	},
	database: {
		file: process.env.TEST ? ':memory:' : (process.env.DB_FILE || 'data/secretsanta.db'),
	},
	notifications: {
		email:    process.env.NOTIFY_EMAIL    !== 'false',
		whatsapp: process.env.NOTIFY_WHATSAPP === 'true',
		sms:      process.env.NOTIFY_SMS      === 'true',
	},
	smsGateway: {
		url: process.env.SMS_GATEWAY_URL || 'https://api.sms-gate.app/3rdparty/v1',
		username: process.env.SMS_GATEWAY_USERNAME,
		password: process.env.SMS_GATEWAY_PASSWORD,
		// Chave de assinatura dos webhooks (no app: Configuracoes > Webhooks > Signing Key). Opcional.
		webhookKey: process.env.SMS_GATEWAY_WEBHOOK_KEY,
	},
	sms: {
		// Intervalo minimo entre consultas de status ao SMS Gateway para o mesmo SMS (alternativa ao webhook)
		statusCheckIntervalMs: process.env.TEST ? 0 : 30 * 1000,
		// Depois deste tempo o status deixa de ser consultado
		statusCheckMaxAgeMs: 3 * 24 * 60 * 60 * 1000,
		// Intervalo entre SMS seguidos para o mesmo numero (a operadora recusa mensagens em sequencia)
		sameNumberIntervalMs: process.env.TEST ? 0 : (Number(process.env.SMS_SAME_NUMBER_INTERVAL_MS) || 30 * 1000),
		// Tempo minimo entre reenvios de SMS para o mesmo participante
		resendCooldownMs: 10 * 60 * 1000,
	},
	email: {
		from: process.env.RESEND_FROM,
		apiKey: process.env.RESEND_API_KEY,
		// Segredo do webhook do Resend (whsec_...), usado para validar os eventos de entrega
		webhookSecret: process.env.RESEND_WEBHOOK_SECRET,
		// Intervalo minimo entre envios (o Resend limita a quantidade de requisicoes por segundo)
		minIntervalMs: process.env.TEST ? 0 : (Number(process.env.EMAIL_MIN_INTERVAL_MS) || 600),
		// Intervalo minimo entre consultas de status ao Resend para o mesmo e-mail (alternativa ao webhook)
		statusCheckIntervalMs: process.env.TEST ? 0 : 30 * 1000,
		// Depois deste tempo o status deixa de ser consultado
		statusCheckMaxAgeMs: 3 * 24 * 60 * 60 * 1000,
		// Tempo minimo entre reenvios para o mesmo participante
		resendCooldownMs: 10 * 60 * 1000,
		// Recusa e-mails cujo dominio nao existe no DNS (ex.: gmail.comx)
		checkDomains: !process.env.TEST && process.env.EMAIL_CHECK_DOMAINS !== 'false',
	},
	suggestions: {
		// Lojas exibidas nas sugestoes de presente, na ordem (amazon, mercadolivre, magalu)
		stores: (process.env.SUGGESTION_STORES || 'amazon,mercadolivre,magalu').split(',').map(s => s.trim()).filter(Boolean),
		// Tag do Amazon Associados (ex.: meusite-20)
		amazonTag: process.env.AFFILIATE_AMAZON_TAG || '',
		// Parametros de afiliado do Mercado Livre anexados a busca (ex.: matt_word=meusite&matt_tool=123456)
		mercadoLivreParams: (process.env.AFFILIATE_MERCADOLIVRE_PARAMS || '').replace(/^\?/, ''),
		// Loja do Parceiro Magalu (ex.: magazinemeusite); sem ela a Magalu nao aparece
		magaluStore: process.env.AFFILIATE_MAGALU_STORE || '',
	},
	templates: {
		emailHost: `emailhost.html`,
		emailParticipant: `emailparticipant.html`,
		textHost: `texthost.txt`,
		textParticipant: `textparticipant.txt`,
	}
}

module.exports = config;

