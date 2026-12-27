{
	"translatorID": "3f5fbcf6-4def-456a-ab74-c4a575bbb748",
	"label": "YÖK Ulusal Tez Merkezi",
	"creator": "Ahmet Raşit Saylık",
	"target": "^https://tez\\.yok\\.gov\\.tr/UlusalTezMerkezi/(tezSorguSonucYeni\\.jsp|SearchTez)",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-04 08:30:15"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Ahmet Raşit Saylık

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

// The site has no page per thesis: search results are rendered from the
// session after a POST to SearchTez, and every result card loads its details
// from small JSON/HTML endpoints.

const LANGUAGES = {
	Türkçe: 'tr',
	İngilizce: 'en',
	Almanca: 'de',
	Fransızca: 'fr',
	Arapça: 'ar',
	Rusça: 'ru',
	İspanyolca: 'es',
	İtalyanca: 'it',
	Farsça: 'fa',
	Azerice: 'az',
	Kırgızca: 'ky',
	Kürtçe: 'ku',
	Japonca: 'ja',
	Çince: 'zh'
};

function detectWeb(doc, _url) {
	if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('.result-card[data-kayitno]');
	for (let row of rows) {
		let index = row.getAttribute('data-index');
		let title = ZU.trimInternal(text(row, '.card-title'));
		if (!index || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[index] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, _url) {
	let items = await Zotero.selectItems(getSearchResults(doc, false));
	if (!items) return;
	let referenceData = getReferenceData(doc);
	for (let index of Object.keys(items)) {
		let card = doc.querySelector(`.result-card[data-index="${index}"]`);
		let meta = (referenceData[index] && referenceData[index].meta) || {};
		await scrape(doc, card, meta);
	}
}

// Basic metadata for every result sits in an inline script:
// const referenceData = { "0": { "meta": { "author": …, "year": …, "type": … } }, … };
function getReferenceData(doc) {
	for (let script of doc.querySelectorAll('script:not([src])')) {
		let match = script.textContent.match(/const referenceData\s*=\s*(\{[\s\S]*?\})\s*;/);
		if (!match) continue;
		try {
			// The object literal ends with a trailing comma, which JSON doesn't allow
			return JSON.parse(match[1].replace(/,\s*\}$/, '}'));
		}
		catch (e) {
			Z.debug('Could not parse referenceData: ' + e);
		}
	}
	return {};
}

async function scrape(doc, card, meta) {
	let query = 'kayitNo=' + encodeURIComponent(card.getAttribute('data-kayitno'))
		+ '&tezNo=' + encodeURIComponent(card.getAttribute('data-tezno'));
	let details = await requestJSON('tezBilgiDetay.jsp?' + query);

	let item = new Zotero.Item('thesis');
	item.title = meta.title || ZU.trimInternal(text(card, '.card-title'));

	// The MLA reference keeps the surname apart: "ÇAMDAL BUDAK, İREM. <i>…"
	let mla = (details.mla_ref || '').match(/^([^,<]+),\s*([^<]+?)\.\s*(?:<i>|")/);
	if (mla) {
		item.creators.push({
			lastName: toTitleCase(mla[1]),
			firstName: toTitleCase(mla[2]),
			creatorType: 'author'
		});
	}
	else if (meta.author) {
		item.creators.push(ZU.cleanAuthor(toTitleCase(meta.author), 'author'));
	}

	// "<strong>Danışman: </strong>PROF. DR. AD SOYAD ; DOÇ. DR. AD SOYAD"
	for (let advisor of withoutLabel(details.danisman).split(';')) {
		advisor = removeAcademicTitles(advisor);
		if (advisor) {
			item.creators.push(ZU.cleanAuthor(toTitleCase(advisor), 'contributor'));
		}
	}

	item.thesisType = getThesisType(meta.type);
	// "ÜNİVERSİTE / ENSTİTÜ / ANABİLİM DALI / Bilim Dalı"
	let place = ZU.cleanTags(details.yer || meta.yer || '').split('/');
	item.university = toTitleCase(place[0]);
	item.date = meta.year || ((details.apa_ref || '').match(/\((\d{4})\)/) || [])[1];
	item.language = LANGUAGES[meta.lang] || meta.lang;

	let abstract = item.language == 'tr'
		? details.trOzet || details.enOzet
		: details.enOzet || details.trOzet;
	if (abstract) {
		item.abstractNote = ZU.trimInternal(ZU.cleanTags(abstract));
	}

	// "<strong>Anahtar Kelime: </strong>Derin öğrenme = Deep learning ; Judo = Judo"
	for (let pair of withoutLabel(details.anahtarKelimeTr).split(';')) {
		let [turkish, english] = pair.split('=').map(part => ZU.trimInternal(part || ''));
		let tag = (item.language == 'tr' ? turkish : english) || turkish || english;
		if (tag) {
			item.tags.push(tag);
		}
	}

	item.archive = 'YÖK Ulusal Tez Merkezi';
	let thesisNumber = card.textContent.match(/Tez No:\s*(\d+)/);
	if (thesisNumber) {
		item.archiveLocation = thesisNumber[1];
	}

	// Only theses whose authors allow it have a full text, and the link works
	// only in the session that ran the search
	let pdfHTML = await requestText('getTezPdf.jsp?' + query);
	let pdfPath = pdfHTML.match(/href=['"](TezGoster\?key=[^'"]+)['"]/);
	if (pdfPath) {
		item.attachments.push({
			url: new URL(pdfPath[1], doc.location.href).href,
			title: 'Full Text PDF',
			mimeType: 'application/pdf'
		});
	}

	item.complete();
}

// Drop the HTML and the "Danışman: " / "Anahtar Kelime: " label
function withoutLabel(html) {
	return ZU.cleanTags(html || '').replace(/^[^:]*:\s*/, '');
}

function removeAcademicTitles(name) {
	return ZU.trimInternal(name)
		.replace(/^(?:(?:PROF|DOÇ|YRD|DR|ÖĞR|ARŞ|GÖR|UZM|OKT)\.\s*|(?:ÜYESİ|GÖREVLİSİ)\s+)+/u, '');
}

// The site writes names in Turkish capitals, so lower-case them with Turkish
// rules ("İ" → "i", "I" → "ı"); the default locale turns "İ" into "i̇"
function toTitleCase(str) {
	return ZU.trimInternal(str || '')
		.toLocaleLowerCase('tr')
		.replace(/(^|[\s\-(])(\S)/gu, (_, before, letter) => before + letter.toLocaleUpperCase('tr'))
		.replace(/ (Ve|İle) /gu, match => match.toLocaleLowerCase('tr'));
}

// "Yüksek Lisans" → "Yüksek lisans tezi", as the site's own references write it
function getThesisType(type) {
	if (!type) return '';
	return type.charAt(0) + type.slice(1).toLocaleLowerCase('tr') + ' tezi';
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://tez.yok.gov.tr/UlusalTezMerkezi/tezSorguSonucYeni.jsp",
		"detectedItemType": false,
		"items": []
	}
]
/** END TEST CASES **/
