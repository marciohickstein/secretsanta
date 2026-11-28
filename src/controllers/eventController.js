"use strict"

const config = require('@config');
const EventModel = require('@models/eventModel');
const ParticipantModel = require('@models/participantModel');
const drawService = require('@services/drawService');
const { validateEvent, checkEmailDomains } = require('@utils/validation');
const { newToken, safeEqual } = require('@utils/security');
const { mapUrl } = require('@utils/address');
const logger = require('@utils/logger');

const NOT_FOUND = { error: true, message: "Evento de amigo secreto não encontrado" };

/* Campos do evento que podem ser exibidos publicamente (sem participantes, tokens ou sorteio) */
const toPublicEvent = (event) => ({
	id: event.id,
	date: event.date,
	location: event.location,
	mapUrl: mapUrl(event),
	amount: event.amount,
	participantsCount: (event.participants || []).length + 1,
	drawn: Boolean(event.event_drawn),
});

/* Links antigos de sorteio (?draw=<token do organizador>) agora levam ao painel */
const redirectToPanel = (req, res, event) => {
	if (!safeEqual(req.query.draw, drawService.organizerToken(event)))
		return res.status(404).json(NOT_FOUND);

	return res.redirect(302, drawService.organizerUrl(config.app.url, event));
}

const eventController = {};

eventController.getOne = async (req, res) => {
	const [event] = await EventModel.get(req.params.id);

	if (!event)
		return res.status(404).json(NOT_FOUND);

	if (req.query.draw !== undefined)
		return redirectToPanel(req, res, event);

	return res.status(200).json(toPublicEvent(event));
};

eventController.create = async (req, res) => {
	const { event, host, participants } = validateEvent(req.body);
	await checkEmailDomains([host, ...participants].map(p => p.email));

	const created = [];
	for (const participant of [host, ...participants]) {
		created.push(await ParticipantModel.create({ ...participant, editToken: newToken() }));
	}

	const eventCreated = await EventModel.create({
		...event,
		host: created[0].id,
		participants: created.slice(1).map(p => p.id),
		adminToken: newToken(),
		created_at: Date.now(),
	});

	// Vincula os participantes ao evento (usado nas sugestoes de presente pelo valor maximo)
	for (const participant of created) {
		await ParticipantModel.update(participant.id, { eventId: eventCreated.id });
	}

	logger.info('Evento criado com sucesso', { eventId: eventCreated.id, participants: created.length });

	const baseUrl = config.app.url;
	drawService.sendOrganizerEmail(baseUrl, eventCreated, created[0]);

	if (config.notifications.sms) {
		drawService.sendOrganizerSms(baseUrl, eventCreated, created[0]);
	}

	// O link do painel vai somente para quem criou o evento
	return res.status(201).json({
		...toPublicEvent(eventCreated),
		organizerUrl: drawService.organizerUrl(baseUrl, eventCreated),
	});
};

module.exports = eventController;
