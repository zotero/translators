{
	"translatorID": "0a20339f-f666-44fe-9fba-08af96027d64",
	"label": "Valgresultat",
	"creator": "Vera de Kok",
	"target": "^https?://(www\\.)?valgresultat\\.no/valg/\\d{4}/(st|ko|fy|sa)\\b",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-11-30 19:59:55"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Vera de Kok

	This file is part of Zotero.

	Zotero is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	Zotero is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
	GNU Affero General Public License for more details.

	You should have received a copy of the GNU Affero General Public License
	along with Zotero. If not, see <http://www.gnu.org/licenses/>.

	***** END LICENSE BLOCK *****
*/

// valgresultat.no (Valgdirektoratet, the Norwegian Directorate of Elections)
// is a single-page app: the HTML is an empty shell. The app's own JSON API
// takes the same name-based path as the page URL:
//   page: https://valgresultat.no/valg/2023/ko/troms%20romsa/senja
//   API:  https://valgresultat.no/api/2023/ko/troms%20romsa/senja

// The site is in Bokmål, Nynorsk, Northern Sámi and English. These are the
// site's own labels (from https://valgresultat.no/i18n, electionWidget.*).
// Place names come from the API and are the same in every language.
const ELECTIONS = {
	nb: { st: 'Stortingsvalg', ko: 'Kommunestyrevalg', fy: 'Fylkestingsvalg', sa: 'Sametingsvalg' },
	nn: { st: 'Stortingsval', ko: 'Kommunestyreval', fy: 'Fylkestingsval', sa: 'Sametingsval' },
	se: { st: 'Stuoradiggeválga', ko: 'Suohkanstivraválga', fy: 'Fylkadiggeválga', sa: 'Sámediggeválga' },
	en: { st: 'Parliamentary election', ko: 'Municipal council election', fy: 'County council election', sa: 'Sami Parliament election' }
};

// Special polling districts. The API names them in Bokmål only (e.g.
// "Uoppgitt krets"); the site shows its own translated label by number instead
// (https://valgresultat.no/i18n, categories.*). Before 2025, 0000 holds the
// advance and special votes.
const SPECIAL_DISTRICTS = {
	'0000': 'otherElectionDay',
	0: 'unspecified',
	9998: 'otherAdvance',
	9999: 'countedAfter17'
};
const CATEGORIES = {
	nb: {
		unspecified: 'Uoppgitt',
		advanceAndSpecial: 'Forhånds- og særskilte stemmer',
		otherAdvance: 'Øvrige forhåndsstemmer',
		otherElectionDay: 'Øvrige valgtingsstemmer',
		countedAfter17: 'Forhåndsstemmer telt etter kl. 17 dagen etter valgdagen'
	},
	nn: {
		unspecified: 'Uoppgjeven',
		advanceAndSpecial: 'Førehands- og særskilde røyster',
		otherAdvance: 'Andre førehandsrøyster',
		otherElectionDay: 'Andre valtingsrøyster',
		countedAfter17: 'Førehandsrøyster som er talde opp etter kl. 17 dagen etter valdagen'
	},
	se: {
		unspecified: 'Ii dieđihan',
		advanceAndSpecial: 'Ovddas- ja erenoamáš jienat',
		otherAdvance: 'Eará ovdagihtii jienat',
		otherElectionDay: 'Eará válgadiggejienat',
		countedAfter17: 'Ovdagihtii jienat lohkkojuvvon maŋŋel dii 1700 válgabeaivvi maŋŋel'
	},
	en: {
		unspecified: 'Unspecified',
		advanceAndSpecial: 'Advance and special votes',
		otherAdvance: 'Other advance votes',
		otherElectionDay: 'Other election day votes',
		countedAfter17: 'Advance votes counted after 17:00 on the day after election day'
	}
};

// API level codes (id.nivaa, the same in every language) below the
// municipality; these get the parent area's name appended
const SUB_LEVELS = ['bydel', 'stemmekrets'];

function getAreaName(id, lang) {
	// Only below the municipality: the country level is nr 0 too
	if (SUB_LEVELS.includes(id.nivaa) && id.nr in SPECIAL_DISTRICTS) {
		let key = (id.nr == '0000' && Number(id.valgaar) < 2025)
			? 'advanceAndSpecial'
			: SPECIAL_DISTRICTS[id.nr];
		return CATEGORIES[lang][key];
	}
	return id.navn;
}

// Same order as the site: ?lang= in the URL wins; otherwise the language the
// app has put on <html lang> (nb-NO, nn-NO, se-NO or en-US) once it has run.
// The raw shell (what translation-server sees) has a hard-coded lang="en",
// so only the app's full codes count. The site's default is Bokmål.
function getLanguage(doc, url) {
	let m = url.match(/[?&]lang=([a-z]{2})/i);
	if (m && ELECTIONS[m[1].toLowerCase()]) {
		return m[1].toLowerCase();
	}
	let htmlLang = doc && doc.documentElement && doc.documentElement.lang;
	m = htmlLang && htmlLang.match(/^(nb|nn|se|en)-(NO|US)$/i);
	if (m) {
		return m[1].toLowerCase();
	}
	return 'nb';
}

function detectWeb(doc, url) {
	if (getApiPath(url)) {
		return 'dataset';
	}
	return false;
}

function getApiPath(url) {
	let m = url.match(/^https?:\/\/(?:www\.)?valgresultat\.no\/valg(\/\d{4}\/(?:st|ko|fy|sa)(?:\/[^?#]*)?)/i);
	if (!m) return null;
	return m[1].replace(/\/+$/, '').toLowerCase();
}

async function doWeb(doc, url) {
	await scrape(doc, url);
}

async function scrape(doc, url) {
	let json = await requestJSON('https://valgresultat.no/api' + getApiPath(url));
	let id = json.id;
	let links = json._links || {};
	let lang = getLanguage(doc, url);

	let item = new Zotero.Item('dataset');
	let title = ELECTIONS[lang][id.valgtype.toLowerCase()] + ' ' + id.valgaar;
	if (id.nivaa != 'land') {
		let area = getAreaName(id, lang);
		if (SUB_LEVELS.includes(id.nivaa) && links.up && links.up.navn) {
			area += ', ' + links.up.navn;
		}
		title += ': ' + area;
	}
	item.title = title;
	// The title is constructed here and the area after the colon matters,
	// so don't let Zotero derive a short title from the part before it
	item.shortTitle = '';

	let lastVotes = json.tidspunkt && json.tidspunkt.sisteStemmer;
	item.date = lastVotes ? lastVotes.split('T')[0] : id.valgaar;
	item.repository = 'Valgdirektoratet';
	item.language = lang;
	item.url = (links.self && links.self.hrefNavn)
		? 'https://valgresultat.no/valg' + links.self.hrefNavn
		: url.replace(/[?#].*$/, '');
	// Keep the language with the link, so the page opens in the cited language
	if (lang != 'nb') {
		item.url += '?lang=' + lang;
	}
	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/ko/buskerud/%C3%B8vre%20eiker",
		"items": [
			{
				"itemType": "dataset",
				"title": "Kommunestyrevalg 2023: Øvre Eiker",
				"creators": [],
				"date": "2023-09-13",
				"language": "nb",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/ko/buskerud/%C3%B8vre+eiker",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/ko/troms%20romsa/senja?lang=nb#partyDistribution",
		"items": [
			{
				"itemType": "dataset",
				"title": "Kommunestyrevalg 2023: Senja",
				"creators": [],
				"date": "2023-09-13",
				"language": "nb",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/ko/troms+romsa/senja",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/fy/vestland?lang=nn#seats",
		"items": [
			{
				"itemType": "dataset",
				"title": "Fylkestingsval 2023: Vestland",
				"creators": [],
				"date": "2023-09-15",
				"language": "nn",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/fy/vestland?lang=nn",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2021/st?lang=en",
		"items": [
			{
				"itemType": "dataset",
				"title": "Parliamentary election 2021",
				"creators": [],
				"date": "2021-09-21",
				"language": "en",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2021/st?lang=en",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/ko/oslo/oslo/frogner?lang=se",
		"items": [
			{
				"itemType": "dataset",
				"title": "Suohkanstivraválga 2023: Frogner, Oslo",
				"creators": [],
				"date": "2023-09-13",
				"language": "se",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/ko/oslo/oslo/frogner?lang=se",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/ko/troms+romsa/senja/uoppgitt+krets?lang=nn",
		"items": [
			{
				"itemType": "dataset",
				"title": "Kommunestyreval 2023: Førehands- og særskilde røyster, Senja",
				"creators": [],
				"date": "2023-09-13",
				"language": "nn",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/ko/troms+romsa/senja/uoppgitt+krets?lang=nn",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
