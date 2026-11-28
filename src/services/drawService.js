"use strict"

const config = require('@config');
const EventModel = require('@models/eventModel');
const ParticipantModel = require('@models/participantModel');
const Template = require('@utils/template');
const notifications = require('@services/notificationService');
const smsNotifications = require('@services/smsNotificationService');
const { newToken } = require('@utils/security');
const { drawParticipants, buildParticipantMessage } = require('@utils/util');
const logger = require('@utils/logger');

const SUBJECT = 'Amigo Secreto';

/* Token do organizador (eventos criados antes do painel usavam drawToken) */
const organizerToken = (event) => event.adminToken || event.drawToken || null;

const organizerUrl = (baseUrl, event) =>
	`${baseUrl}/painel.html?event=${encodeURIComponent(event.id)}&token=${encodeURIComponent(organizerToken(event))}`;

/* Carrega os participantes do evento (organizador primeiro); antigos sem token de edicao recebem um */
async function loadParticipants(event) {
	const list = [];

	for (const id of [event.host, ...(event.participants || [])]) {
		let [participant] = await ParticipantModel.get(id);

		if (!participant) return null;

		if (!participant.editToken) {
			participant = await ParticipantModel.update(participant.id, { editToken: newToken() });
		}

		list.push(participant);
	}

	return list;
}

const withLinks = (baseUrl, eventId, participant) => ({
	...participant,
	urlAddWishList: `${baseUrl}/crudWishlist.html?idparticipant=${encodeURIComponent(participant.id)}&token=${encodeURIComponent(participant.editToken)}`,
	urlShowWishList: `${baseUrl}/wishlist.html?idparticipant=${encodeURIComponent(participant.id)}&idevent=${encodeURIComponent(eventId)}`,
});

/* E-mail do organizador com o link do painel */
function sendOrganizerEmail(baseUrl, event, host) {
	const url = organizerUrl(baseUrl, event);
	const template = new Template();

	template.assign('HOST_NAME', host.name);
	template.assign('URL_PANEL', url);

	if (config.notifications.email) {
		template.setTemplate(config.templates.emailHost, true);
		notifications.sendTrackedEmail(host, 'organizer', SUBJECT, template.replace());
	}
}

/* SMS do organizador com o link do painel */
function sendOrganizerSms(baseUrl, event, host) {
	if (!host.celphone) return null;

	const template = new Template();
	template.assign('HOST_NAME', host.name);
	template.assign('URL_PANEL', organizerUrl(baseUrl, event));
	template.setTemplate(config.templates.textHost, true);

	return smsNotifications.sendTrackedSms(host, 'organizer', SUBJECT, template.replace());
}

/* SMS do sorteio para um participante (friend), indicando quem ele tirou (receiver) */
function sendDrawSms(baseUrl, event, hostName, friend, receiver) {
	if (!friend.celphone) return null;

	const secret = {
		friend: withLinks(baseUrl, event.id, friend),
		receiver: withLinks(baseUrl, event.id, receiver),
	};

	const text = buildParticipantMessage(config.templates.textParticipant, secret, hostName, event.message);
	return smsNotifications.sendTrackedSms(secret.friend, 'draw', SUBJECT, text);
}

/* E-mail do sorteio para um participante (friend), indicando quem ele tirou (receiver) */
function sendDrawEmail(baseUrl, event, hostName, friend, receiver) {
	const secret = {
		friend: withLinks(baseUrl, event.id, friend),
		receiver: withLinks(baseUrl, event.id, receiver),
	};

	const html = buildParticipantMessage(config.templates.emailParticipant, secret, hostName, event.message);
	return notifications.sendTrackedEmail(secret.friend, 'draw', SUBJECT, html);
}

/*
 * Realiza o sorteio. Retorna o evento atualizado ou null se ja estava sorteado.
 * Os e-mails sao enviados em segundo plano (fila).
 */
async function draw(baseUrl, event) {
	const participants = await loadParticipants(event);

	if (!participants || participants.length < config.limits.minParticipants) {
		throw new Error(`Participantes do evento ${event.id} não encontrados`);
	}

	const pairs = drawParticipants(participants);

	// Marca o sorteio e grava os pares numa unica escrita atomica: evita sorteio/envio em duplicidade
	// e nunca deixa um evento sorteado sem pares
	const updated = await EventModel.update(event.id, {
		event_drawn: Date.now(),
		participants_drawn: pairs.map(({ friend, receiver }) => ({ friend: friend.id, receiver: receiver.id })),
	}, { onlyIf: current => !current.event_drawn });

	if (!updated) return null;

	const hostName = participants[0].name;

	if (config.notifications.email) {
		for (const { friend, receiver } of pairs) {
			sendDrawEmail(baseUrl, updated, hostName, friend, receiver);
		}
	}

	if (config.notifications.sms) {
		for (const { friend, receiver } of pairs) {
			sendDrawSms(baseUrl, updated, hostName, friend, receiver);
		}
	}

	logger.info('Sorteio realizado', { eventId: event.id, participants: participants.length });

	return updated;
}

/*
 * Reenvia a mensagem adequada ao momento do evento para um participante.
 * channel: 'email' (padrao) ou 'sms'
 */
async function resend(baseUrl, event, participant, channel = 'email') {
	const [host] = await ParticipantModel.get(event.host);

	if (!event.event_drawn) {
		if (participant.id !== event.host) return false;
		if (channel === 'sms') sendOrganizerSms(baseUrl, event, participant);
		else sendOrganizerEmail(baseUrl, event, participant);
		return true;
	}

	const pair = (event.participants_drawn || []).find(p => p.friend === participant.id);
	if (!pair) return false;

	let [receiver] = await ParticipantModel.get(pair.receiver);
	if (!receiver) return false;

	if (channel === 'sms') sendDrawSms(baseUrl, event, host ? host.name : '', participant, receiver);
	else sendDrawEmail(baseUrl, event, host ? host.name : '', participant, receiver);
	return true;
}

module.exports = { organizerToken, organizerUrl, loadParticipants, sendOrganizerEmail, sendOrganizerSms, draw, resend };
