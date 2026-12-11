{
	"translatorID": "4c272290-7ac4-433e-862d-244884ed285a",
	"label": "OPAC SBN",
	"creator": "Abe Jellinek",
	"target": "^https://opac\\.sbn\\.it/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 98,
	"inRepository": true,
	"translatorType": 12,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-11 21:06:49"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Abe Jellinek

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

const OPAC_BASE = 'https://opac.sbn.it';

// Record pages: /-/opac-adv/detail/VIA0187744, /-/opac-adv/index/2/ITICCUVIA0187744,
// and the MARC21/UNIMARC views /-/opac-adv/marc21/VIA0187744
const RECORD_RE = /\/-\/opac-[a-z]+\/(?:detail|marc21|unimarc|index\/\d+)\/(?:ITICCU)?([A-Z0-9]{3}\d{7})\b/;

function detectWeb(doc, url) {
	if (RECORD_RE.test(url)) {
		return 'book';
	}
	if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	let main = doc.querySelector('#main-content');
	if (main && url.includes('/risultati-ricerca')) {
		Z.monitorDOMChanges(main);
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	let items = {};
	let found = false;
	let rows = doc.querySelectorAll('a[href*="/opac-adv/index/"]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.querySelector('.card-title')?.textContent || row.textContent);
		if (!RECORD_RE.test(href) || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, url) {
	if (detectWeb(doc, url) == 'multiple') {
		let items = await Zotero.selectItems(getSearchResults(doc, false));
		if (!items) return;
		for (let url of Object.keys(items)) {
			await translateRecord(await fetchRecord(url.match(RECORD_RE)[1]));
		}
	}
	else {
		await translateRecord(await fetchRecord(url.match(RECORD_RE)[1]));
	}
}

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Italy: 978-88, 979-12
	let isbn = ZU.cleanISBN(item.ISBN);
	return /^(97[89])?88|^97912/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	let json = await requestJSON(`${OPAC_BASE}/opacmobilegw/search.json?isbn=${isbn}`);
	let candidates = json.briefRecords || [];
	// The search also matches ISBNs of other editions noted on a record, so
	// prefer records whose primary ISBN is the one we're looking for
	let exact = candidates.filter(r => r.isbn && ZU.cleanISBN(r.isbn) == isbn);
	if (exact.length) candidates = exact;
	if (!candidates.length) return;

	// The union catalog often holds several records for one book, some
	// much sparser than others (no author headings, etc.), so take the fullest
	let best;
	for (let candidate of candidates.slice(0, 3)) {
		// codiceIdentificativo is e.g. IT\ICCU\VIA\0187744
		let bid = candidate.codiceIdentificativo.replace(/^IT\\ICCU\\/, '').replace(/\\/g, '');
		let lines = await fetchRecord(bid);
		if (!best || lines.length > best.length) best = lines;
	}
	await translateRecord(best);
}

// Returns the record's MARC21 fields as lines, e.g.
// "245 10$aEducazione siberiana /$cNicolai Lilin."
async function fetchRecord(bid) {
	let json = await requestJSON(`${OPAC_BASE}/o/opac-api/title-marc21?id=${encodeURIComponent(bid)}&core=sbn&page=1`);
	if (!json.data || !json.data.html) {
		throw new Error(`No MARC record for ${bid}`);
	}
	return Array.from(
		new DOMParser().parseFromString(json.data.html, 'text/html').querySelectorAll('li'),
		li => li.textContent
	);
}

async function translateRecord(lines) {
	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('a6ee60df-1ddc-4aae-bb25-45e0537be973'); // MARC
	let marc = await translator.getTranslatorObject();
	let record = new marc.record();
	for (let line of lines) {
		let leader = line.match(/^LEADER (.+)$/);
		if (leader) {
			record.leader = leader[1];
			continue;
		}
		let field = line.match(/^(\d{3}) (..)(\$.*)$/);
		if (!field) continue;
		let [, tag, indicators, content] = field;
		// SBN writes square brackets as \...!, e.g. "Roma \etc.!"
		content = content.replace(/\\([^\\!$]*)!/g, '[$1]');
		record.addField(tag, indicators, content.replace(/\$(?=[a-z0-9])/g, marc.subfieldDelimiter));
	}

	let item = new Zotero.Item();
	record.translate(item);

	// A volume of a multipart work links to its parent in 773, which makes
	// MARC think it's an article. Trust the leader instead.
	if (record.leader.substr(6, 2) == 'am') {
		item.itemType = 'book';
	}
	// Such volumes have titles like "8: La Banca d'Italia in Africa"
	// (the number is also the series number)
	if (getFields(lines, '773').length && /^\d+: /.test(item.title)) {
		// The subtitle is in $p, which MARC joins with a period
		item.title = item.title.replace(/^\d+: /, '').replace(/\. (?=\p{Ll})/u, ': ');
	}
	if (item.place) {
		item.place = item.place.replace(/\s*\[etc\.?\]/, '');
	}

	// SBN uses 830 rather than 490 for series. The 830 can repeat $a with
	// the series' corporate body, so take only the first one.
	if (!item.series) {
		let series = getFields(lines, '830')[0];
		if (series) {
			item.series = getSubfield(series, 'a');
			let number = getSubfield(series, 'v');
			if (number) item.seriesNumber = number;
		}
	}
	if (item.series) {
		item.series = item.series.replace(/\s*[;,.:]$/, '');
	}

	// 700s with no relator code come out as authors, but they're often
	// translators or editors. Use the statement of responsibility to tell.
	let responsibility = getSubfield(getFields(lines, '245')[0] || '', 'c') || '';
	for (let field of getFields(lines, '700')) {
		if (getSubfield(field, '4')) continue;
		let lastName = (getSubfield(field, 'a') || '').split(',')[0].trim();
		let creator = item.creators.find(c => c.lastName == lastName);
		if (!lastName || !creator) continue;
		let statement = responsibility.split(';').find(s => s.includes(lastName)) || '';
		if (/\bcura\b|\bedit/i.test(statement)) {
			creator.creatorType = 'editor';
		}
		else if (/\btrad/i.test(statement)) {
			creator.creatorType = 'translator';
		}
		else {
			creator.creatorType = 'contributor';
		}
	}

	item.complete();
}

// Returns the contents of each field with the given tag, e.g. "$aTorino :$bEinaudi,$c2010"
function getFields(lines, tag) {
	return lines.filter(line => line.startsWith(tag + ' '))
		.map(line => line.substring(6));
}

function getSubfield(content, code) {
	let match = content.match(new RegExp('\\$' + code + '([^$]*)'));
	return match ? match[1].trim() : null;
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "search",
		"input": {
			"ISBN": "9788806202569"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Educazione siberiana",
				"creators": [
					{
						"firstName": "Nicolai",
						"lastName": "Lilin",
						"creatorType": "author"
					}
				],
				"date": "2010",
				"ISBN": "9788806202569 9788806219581",
				"abstractNote": "Cosa significa nascere, crescere, diventare adulti in una terra di nessuno, in un posto che pare fuori dal mondo? Pochi forse hanno sentito nominare la Transnistria, regione dell'ex Urss autoproclamatasi indipendente nel 1990 ma non riconosciuta da nessuno Stato. In Transnistria, ai tempi di questa storia, la criminalità era talmente diffusa che un anno di servizio in polizia ne valeva cinque, proprio come in guerra. Nel quartiere Fiume Basso si viveva seguendo la tradizione siberiana e i ragazzi si facevano le ossa scontrandosi con gli sbirri o i minorenni delle altre bande. Lanciando molotov contro il distretto di polizia, magari: Quando le vedevo attraversare il muro e sentivo le piccole esplosioni seguite dalle grida degli sbirri e dai primi segni di fumo nero che come fantastici draghi si alzavano in aria, mi veniva da piangere tanto ero felice. La scuola della strada voleva che presto dal coltello si passasse alla pistola. Eravamo abituati a parlare di galera come altri ragazzini parlano del servizio militare o di cosa faranno da grandi. Ma l'apprendistato del male e del bene, per la comunità siberiana, è complesso, perché si tratta d'imparare a essere un ossimoro, cioè un criminale onesto. Con uno stile intenso ed espressivo, anche in virtù di una buona ma non perfetta padronanza dell'italiano, a tratti spiazzante, con una sua dimensione etica, oppure decisamente comico, Nicolai Lilin racconta un mondo incredibile, tragico, dove la ferocia e l'altruismo convivono con naturalezza",
				"callNumber": "853.92",
				"language": "ita",
				"libraryCatalog": "OPAC SBN",
				"numPages": "343",
				"place": "Torino",
				"publisher": "Einaudi",
				"series": "Super ET",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "8834307313"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Platone e i fondamenti della metafisica: saggio sulla teoria dei principi e sulle dottrine non scritte di Platone",
				"creators": [
					{
						"firstName": "Hans Joachim",
						"lastName": "Krämer",
						"creatorType": "author"
					},
					{
						"firstName": "Giovanni",
						"lastName": "Reale",
						"creatorType": "translator"
					}
				],
				"date": "2001",
				"ISBN": "9788834307311",
				"callNumber": "110.92",
				"edition": "6. ed",
				"language": "ita grc",
				"libraryCatalog": "OPAC SBN",
				"numPages": "472",
				"place": "Milano",
				"publisher": "Vita e pensiero",
				"series": "Pubblicazioni del Centro di ricerche di metafisica. Temi metafisici e problemi del pensiero antico",
				"seriesNumber": "1",
				"shortTitle": "Platone e i fondamenti della metafisica",
				"attachments": [],
				"tags": [
					{
						"tag": "Metafisica"
					},
					{
						"tag": "Platone"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9791221472356"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Lettere di Manina dal Madagascar: come aiutare i paesi del Terzo Mondo",
				"creators": [
					{
						"firstName": "Manina",
						"lastName": "Consiglio",
						"creatorType": "author"
					},
					{
						"firstName": "Fabrizio",
						"lastName": "Tomaselli",
						"creatorType": "editor"
					}
				],
				"date": "2023",
				"ISBN": "9791221472356",
				"abstractNote": "Questo libro propone la raccolta delle lettere che Manina Consiglio ha inviato ai suoi amici dal Madagascar, dove vive dal 1997. Ha costruito scuole, ambulatori, pozzi e ha dato un impulso importante e pubblicamente riconosciuto alla lotta alla povertà e al diritto all'istruzione, alla sanità, alla vita. Soltanto per restare nel fondamentale ambito dell'istruzione, sono 325 le scuole costruite che ospitano ben 18.500 alunni, dalla materna alle superiori. Una cronaca ricca di particolari che descrive il lavoro mensile e talvolta giornaliero che impegna Manina ed i suoi collaboratori e che disegna un modo differente di costruire solidarietà. Il suo aiuto al cosiddetto terzo mondo è diverso e spesso quasi in contrasto con la versione della cooperazione ufficiale alla quale siamo abituati ad essere introdotti da media e politica nel nostro ricco mondo occidentale. Manina spiega spesso in modo chiaro e con esempi concreti come dovrebbe a suo avviso svilupparsi l'aiuto e la solidarietà a questi popoli, ma non ne fa una teoria o una palestra dialettica: semplicemente opera e offre i risultati come prova dell'efficacia del suo sistema. Manina è nata a Napoli, si è laureata in Filosofia ed ha insegnato per tanti anni nella scuola italiana. Poi ha deciso di dare una svolta alla sua vita e si è trasferita in Madagascar dove vive e continua a operare socialmente in favore del popolo malgascio",
				"callNumber": "338.91091724",
				"language": "ita",
				"libraryCatalog": "OPAC SBN",
				"numPages": "269",
				"place": "Lecce",
				"publisher": "Youcanprint",
				"shortTitle": "Lettere di Manina dal Madagascar",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "8842056863"
		},
		"items": [
			{
				"itemType": "book",
				"title": "La Banca d'Italia in Africa: introduzione all'attività dell'istituto di emissione nelle colonie dall'età crispina alla seconda guerra mondiale",
				"creators": [
					{
						"firstName": "Ercole",
						"lastName": "Tuccimei",
						"creatorType": "author"
					}
				],
				"date": "1999",
				"ISBN": "9788842056867",
				"callNumber": "332.110945",
				"language": "ita",
				"libraryCatalog": "OPAC SBN",
				"numPages": "358",
				"place": "Roma",
				"publisher": "Laterza",
				"series": "Collana storica della Banca d'Italia. Serie Contributi",
				"seriesNumber": "8",
				"shortTitle": "La Banca d'Italia in Africa",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://opac.sbn.it/risultati-ricerca-avanzata/-/opac-adv/detail/VIA0187744",
		"items": [
			{
				"itemType": "book",
				"title": "Educazione siberiana",
				"creators": [
					{
						"firstName": "Nicolai",
						"lastName": "Lilin",
						"creatorType": "author"
					}
				],
				"date": "2010",
				"ISBN": "9788806202569 9788806219581",
				"abstractNote": "Cosa significa nascere, crescere, diventare adulti in una terra di nessuno, in un posto che pare fuori dal mondo? Pochi forse hanno sentito nominare la Transnistria, regione dell'ex Urss autoproclamatasi indipendente nel 1990 ma non riconosciuta da nessuno Stato. In Transnistria, ai tempi di questa storia, la criminalità era talmente diffusa che un anno di servizio in polizia ne valeva cinque, proprio come in guerra. Nel quartiere Fiume Basso si viveva seguendo la tradizione siberiana e i ragazzi si facevano le ossa scontrandosi con gli sbirri o i minorenni delle altre bande. Lanciando molotov contro il distretto di polizia, magari: Quando le vedevo attraversare il muro e sentivo le piccole esplosioni seguite dalle grida degli sbirri e dai primi segni di fumo nero che come fantastici draghi si alzavano in aria, mi veniva da piangere tanto ero felice. La scuola della strada voleva che presto dal coltello si passasse alla pistola. Eravamo abituati a parlare di galera come altri ragazzini parlano del servizio militare o di cosa faranno da grandi. Ma l'apprendistato del male e del bene, per la comunità siberiana, è complesso, perché si tratta d'imparare a essere un ossimoro, cioè un criminale onesto. Con uno stile intenso ed espressivo, anche in virtù di una buona ma non perfetta padronanza dell'italiano, a tratti spiazzante, con una sua dimensione etica, oppure decisamente comico, Nicolai Lilin racconta un mondo incredibile, tragico, dove la ferocia e l'altruismo convivono con naturalezza",
				"callNumber": "853.92",
				"language": "ita",
				"libraryCatalog": "OPAC SBN",
				"numPages": "343",
				"place": "Torino",
				"publisher": "Einaudi",
				"series": "Super ET",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://opac.sbn.it/risultati-ricerca-avanzata?fieldstruct%5B1%5D=ricerca.parole_tutte%3A4%3D6&struct%3A1001=ricerca.parole_almeno_una%3A%40or%40&fieldvalue%5B1%5D=educazione+siberiana+lilin&fieldaccess%5B1%5D=Keywords%3A1016",
		"items": "multiple"
	}
]
/** END TEST CASES **/
