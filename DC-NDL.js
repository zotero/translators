{
	"translatorID": "6fcd05ea-498a-40d9-bae9-1a5df7c8b9d3",
	"label": "DC-NDL",
	"creator": "Sebastian Karcher",
	"target": "xml",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 50,
	"configOptions": {
		"dataMode": "xml/dom"
	},
	"inRepository": true,
	"translatorType": 1,
	"lastUpdated": "2026-12-13 20:40:44"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Sebastian Karcher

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


// DC-NDL (RDF/XML), the metadata format of the National Diet Library of Japan,
// as returned by the NDL Search SRU/OAI-PMH APIs and NDL Search's "DC-NDL (RDF)"
// download. API docs: https://ndlsearch.ndl.go.jp/help/api/specifications

const NS = {
	rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
	dc: 'http://purl.org/dc/elements/1.1/',
	dcterms: 'http://purl.org/dc/terms/',
	dcndl: 'http://ndl.go.jp/dcndl/terms/',
	foaf: 'http://xmlns.com/foaf/0.1/'
};

const ITEM_TYPES = {
	Book: 'book',
	Thesis: 'thesis',
	Map: 'map',
	Article: 'journalArticle'
};

// Role words in statements of responsibility (dc:creator), e.g. "松岡佑子 訳".
// Checked in this order, so that 編著 is an editor and 監訳 a translator
const ROLES = {
	translator: /(?:訳|訳注|訳註|訳編|翻訳)$/,
	// 監修 is the supervising/general editor of this book; series editors
	// appear in the series statement, not in dc:creator
	editor: /(?:編|編集|編著|編集委員|編集代表|責任編集|監修)$/,
	author: /(?:著|作|文|原作|原著|述|撰|執筆|作画|漫画|脚本|著者代表)$/,
	contributor: /(?:絵|画|イラスト|写真|解説|校注|校訂|注|構成)$/
};

// NDLSH subdivisions that only give the period ("日本--歴史--江戸時代",
// "日本--歴史--1868-1945") or the form of the book ("--辞典", "--伝記")
const PERIOD_SUBDIVISION = /^([\d-]+|.+時代|.+世紀|(明治|大正|昭和|平成|令和)(前期|中期|後期)|古代|中世|近世|近代|現代)$/;
const FORM_SUBDIVISION = /^(辞典|事典|便覧|論文集|書目|文献目録|索引|年表|年鑑|図集|図録|写真集|画集|地図|統計|雑誌|名簿|目録|伝記|抄録|用語集|問題集|法令集|判例集|楽譜|解題)$/;

function detectImport() {
	let text = '';
	let line;
	for (let i = 0; i < 50 && (line = Zotero.read()) !== false; i++) {
		text += line;
		if (text.length > 20000) break;
	}
	return text.includes(NS.dcndl) && /<(?:\w+:)?BibResource\b/.test(text);
}

function doImport() {
	let doc = Zotero.getXML();
	// Records can have a second BibResource with the same URI that only lists
	// holdings; it has no title
	for (let bib of ZU.xpath(doc, '//dcndl:BibResource[dcterms:title or dc:title]', NS)) {
		scrapeBibResource(bib, bib.getAttributeNS(NS.rdf, 'about'));
	}
}

// Text values of child elements, taking rdf:value from an rdf:Description
// where present (this skips dcndl:transcription readings)
function getValues(node, path) {
	return ZU.xpath(node, path, NS).map((el) => {
		let description = ZU.xpath(el, './rdf:Description', NS)[0];
		let value = description ? ZU.xpathText(description, './rdf:value', NS) : el.textContent;
		return ZU.trimInternal(value || '');
	}).filter(Boolean);
}

function getValue(node, path) {
	return getValues(node, path)[0] || '';
}

function cleanTitle(title) {
	return title.replace(/\s+:\s+/g, ': ');
}

function scrapeBibResource(bib, uri) {
	let materialTypes = ZU.xpath(bib, './dcndl:materialType', NS)
		.map(el => (el.getAttributeNS(NS.rdf, 'resource') || '').split('/').pop());
	let itemType = materialTypes.map(type => ITEM_TYPES[type]).find(Boolean) || 'book';
	let item = new Zotero.Item(itemType);

	let notes = getValues(bib, './dcterms:description');
	let originalTitleNote = notes.map(note => note.match(/原タイトル\s*[:：]\s*(.+)/)).find(Boolean);
	let alternatives = getValues(bib, './dcndl:alternative');

	// Title without the volume, which dcterms:title includes ("鬼滅の刃. 1")
	let title = getValue(bib, './dc:title') || getValue(bib, './dcterms:title');
	item.volume = getValue(bib, './dcndl:volume');
	if (item.volume) {
		// The volume's own title is an alternative title that is neither
		// the original title of a translation nor part of the main title
		let volumeTitle = alternatives.find(alt => !title.includes(alt)
			&& !(originalTitleNote && originalTitleNote[1].startsWith(alt)));
		if (volumeTitle) title += ': ' + volumeTitle;
	}
	item.title = cleanTitle(title);

	if (originalTitleNote) {
		let original = alternatives.find(alt => originalTitleNote[1].startsWith(alt)) || originalTitleNote[1];
		item.extra = 'Original Title: ' + original.replace(/\.$/, '');
	}

	item.creators = getCreators(bib);

	let series = getValue(bib, './dcndl:seriesTitle');
	if (series) {
		let [seriesTitle, seriesNumber] = series.split(/\s*;\s*/);
		item.series = cleanTitle(seriesTitle);
		item.seriesNumber = seriesNumber;
	}
	item.edition = getValue(bib, './dcndl:edition');

	let publisher = ZU.xpath(bib, './dcterms:publisher/foaf:Agent', NS)[0];
	if (publisher) {
		item.publisher = ZU.xpathText(publisher, './foaf:name', NS);
		item.place = ZU.xpathText(publisher, './dcndl:location', NS);
	}

	// "2016.6" -> "2016-06"
	let date = getValue(bib, './dcterms:date').match(/^(\d{4})(?:\.(\d{1,2}))?(?:\.(\d{1,2}))?/);
	if (date) {
		item.date = [date[1], date[2], date[3]].filter(Boolean).map(part => part.padStart(2, '0')).join('-');
	}
	else {
		item.date = getValue(bib, './dcterms:issued');
	}

	// "462p ; 22cm", "276,4p ; 18cm", "xii, 300p"
	let pages = getValue(bib, './dcterms:extent').match(/([\d,]+)\s*p\b/);
	if (pages) item.numPages = pages[1].split(',')[0];

	item.ISBN = ZU.xpath(bib, './dcterms:identifier', NS)
		.filter(el => /\/ISBN$/.test(el.getAttributeNS(NS.rdf, 'datatype')))
		.map(el => ZU.cleanISBN(el.textContent) || el.textContent)
		.join(' ');
	item.language = getValue(bib, './dcterms:language');

	let isNDL = /\/R100000002-/.test(uri);
	if (isNDL) {
		// Abstracts in other providers' records can be junk (e.g. series names)
		item.abstractNote = getValues(bib, './dcterms:abstract').join('\n');
	}
	item.libraryCatalog = isNDL ? 'National Diet Library' : 'NDL Search';

	// Subject headings (NDLSH etc.) are described resources; classifications
	// are bare URIs. Drop period and form subdivisions from the headings.
	for (let subject of ZU.xpath(bib, './dcterms:subject/rdf:Description/rdf:value', NS)) {
		let tag = subject.textContent.split('--')
			.filter((part, i) => i == 0 || !(PERIOD_SUBDIVISION.test(part) || FORM_SUBDIVISION.test(part)))
			.join('--');
		if (!item.tags.some(existing => existing.tag == tag)) item.tags.push({ tag });
	}

	// NDC and NDLC class numbers are shared by many books, so only use NDL's
	// own shelf mark (請求記号, e.g. "Y9-M99-228"). It is only in records that
	// include holdings, such as NDL Search's "DC-NDL (RDF)" download.
	if (isNDL) {
		let itemURI = uri.replace(/#.*$/, '') + '#item';
		let holding = ZU.xpath(bib.ownerDocument, '//dcndl:Item', NS)
			.find(el => el.getAttributeNS(NS.rdf, 'about') == itemURI);
		if (holding) item.callNumber = ZU.xpathText(holding, './dcndl:callNumber', NS);
	}

	if (item.edition && isFirstEdition(item.edition)) delete item.edition;
	item.complete();
}

function getRole(token) {
	let parts = token.replace(/^[[［(（]?(?:ほか|他)[\]］)）]?/, '').split(/[・･]/);
	let roles = parts.map(part => Object.keys(ROLES).find(role => ROLES[role].test(part)));
	if (!parts[0] || roles.includes(undefined)) return null;
	// e.g. "訳・解説" -> translator, "作・絵" -> author, "原作・監修" -> author
	return ['translator', 'author', 'editor', 'contributor'].find(role => roles.includes(role));
}

function normalizeName(name) {
	return name.normalize('NFKC').replace(/[\s,.・･=]/g, '');
}

// Names and roles come from the transcribed statements ("J.K.ローリング 作",
// "大津透, 桜井英治 編集委員"); where a name matches an authority heading
// ("夏目, 漱石, 1867-1916"), the heading supplies the last/first name split
function getCreators(bib) {
	let headings = ZU.xpath(bib, './dcterms:creator/foaf:Agent/foaf:name', NS).map((el) => {
		// Drop dates and other qualifiers after the second comma
		let [lastName, firstName] = el.textContent.split(/\s*,\s*/);
		return { lastName, firstName, key: normalizeName(lastName + (firstName || '')) };
	});
	let statements = ZU.xpath(bib, './dc:creator', NS).map(el => ZU.trimInternal(el.textContent));

	let creators = [];
	if (!statements.length) {
		for (let heading of headings) {
			creators.push(makeCreator(heading, 'author'));
		}
		return creators;
	}

	for (let statement of statements) {
		let names = statement;
		let creatorType = 'author';
		let match = statement.match(/^(.*\S)\s*[[［]([^\]］]+)[\]］]$/) || statement.match(/^(.*\S)\s+(\S+)$/);
		let role = match && getRole(match[2]);
		if (role) {
			names = match[1];
			creatorType = role;
		}
		// "竹田恵子 [ほか]" (et al.)
		names = names.replace(/\s*[[［]?(?:ほか|他)[\]］]?$/, '');
		for (let name of names.split(/\s*[,，、]\s*/)) {
			if (!name) continue;
			let heading = headings.find(h => h.key == normalizeName(name));
			creators.push(heading ? makeCreator(heading, creatorType) : { lastName: name, creatorType, fieldMode: 1 });
		}
	}
	return creators;
}

function makeCreator(heading, creatorType) {
	if (!heading.firstName) {
		return { lastName: heading.lastName, creatorType, fieldMode: 1 };
	}
	return { lastName: heading.lastName, firstName: heading.firstName, creatorType };
}

// First-edition statements ("1st ed.", "1. utgave", "初版") aren't cited
const FIRST_EDITION = /^(?:(?:1|i|first|primera|primeira|première|premiere|prima|erste|eerste|første|forste|första|fyrsta|ensimmäinen|prvo|prva|první|pierwsze)(?:\s*(?:\.|st|ª|º|a|o|e|er|re|ère|ste|-?a))*\.?\s*(?:ed|edn|edition|edición|edicion|edição|edicao|éd|édition|edizione|auflage|aufl|ausgabe|ausg|uitgave|uitg|druk|utgave|utg|utgåva|utgåvan|upplaga|upplagan|uppl|udgave|udgaven|utgaven|útgáfan|udg|útgáfa|útg|painos|p|izdanje|izd|vydání|vyd|wydanie|wyd|oplag)|(?:ed|edición|edição|éd|wyd|izd|vyd|aufl|utg|udg|útg)\.?\s*(?:1|i)|(?:初版|第1版|第一版)(?:第?\d+刷)?|chu ban|shohan|מהדורה ראשונה|מהד(?:ורה|')?\s*1)\.?$/i;
const PRINTING = /^(?:\d+|i+)(?:\s*(?:\.|st|nd|rd|th|ª|º|e|er|re|ère))*\.?\s*(?:oplag|opplag|oppl|impr|impression|printing|tirage|nakład|reimpr|reimpresión|reimpressão|nachdruck|tryk|tryckning|prentun|painos|刷)\.?$|^第?\d+刷$/i;

function isFirstEdition(edition) {
	let parts = edition.replace(/[[\]]/g, '')
		.split(/\s*[,;/]\s*|\s+-\s+/)
		.map(part => part.trim())
		.filter(Boolean);
	return parts.some(part => FIRST_EDITION.test(part))
		&& parts.every(part => FIRST_EDITION.test(part) || PRINTING.test(part));
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "import",
		"input": "<rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\" xmlns:rdfs=\"http://www.w3.org/2000/01/rdf-schema#\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:dcndl=\"http://ndl.go.jp/dcndl/terms/\" xmlns:foaf=\"http://xmlns.com/foaf/0.1/\" xmlns:owl=\"http://www.w3.org/2002/07/owl#\">\n  <dcndl:BibAdminResource rdf:about=\"https://ndlsearch.ndl.go.jp/books/R100000002-I027321240\">\n    <dcndl:catalogingStatus>C7</dcndl:catalogingStatus>\n    <dcndl:catalogingRule>ncr/1987</dcndl:catalogingRule>\n    <dcterms:description>type : book</dcterms:description>\n    <dcndl:bibRecordCategory>R100000002</dcndl:bibRecordCategory>\n    <dcndl:bibRecordSubCategory>115</dcndl:bibRecordSubCategory>\n    <dcndl:record rdf:resource=\"https://ndlsearch.ndl.go.jp/books/R100000002-I027321240#material\"/>\n  </dcndl:BibAdminResource>\n  <dcndl:BibResource rdf:about=\"https://ndlsearch.ndl.go.jp/books/R100000002-I027321240#material\">\n    <rdfs:seeAlso rdf:resource=\"http://id.ndl.go.jp/jpno/22740403\"/>\n    <rdfs:seeAlso rdf:resource=\"http://id.ndl.go.jp/bib/027321240\"/>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/JPNO\">22740403</dcterms:identifier>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/NDLBibID\">027321240</dcterms:identifier>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/TOHANMARCNO\">07368153</dcterms:identifier>\n    <rdfs:seeAlso rdf:resource=\"http://iss.ndl.go.jp/isbn/9784088807232\"/>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/ISBN\">978-4-08-880723-2</dcterms:identifier>\n    <dcterms:title>鬼滅の刃. 1</dcterms:title>\n    <dc:title>\n      <rdf:Description>\n        <rdf:value>鬼滅の刃</rdf:value>\n        <dcndl:transcription>キメツ ノ ヤイバ</dcndl:transcription>\n      </rdf:Description>\n    </dc:title>\n    <dcndl:volume>\n      <rdf:Description>\n        <rdf:value>1</rdf:value>\n        <dcndl:transcription>1</dcndl:transcription>\n      </rdf:Description>\n    </dcndl:volume>\n    <dcndl:alternative>\n      <rdf:Description>\n        <rdf:value>残酷</rdf:value>\n        <dcndl:transcription>ザンコク</dcndl:transcription>\n      </rdf:Description>\n    </dcndl:alternative>\n    <dcndl:seriesTitle>\n      <rdf:Description>\n        <rdf:value>ジャンプコミックス</rdf:value>\n        <dcndl:transcription>ジャンプ コミックス</dcndl:transcription>\n      </rdf:Description>\n    </dcndl:seriesTitle>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/001234347\">\n        <foaf:name>吾峠, 呼世晴</foaf:name>\n        <dcndl:transcription>ゴトウゲ, コヨハル</dcndl:transcription>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dc:creator>吾峠呼世晴 著</dc:creator>\n    <dcterms:publisher>\n      <foaf:Agent>\n        <foaf:name>集英社</foaf:name>\n        <dcndl:transcription>シュウエイシャ</dcndl:transcription>\n        <dcndl:location>東京</dcndl:location>\n      </foaf:Agent>\n    </dcterms:publisher>\n    <dcndl:publicationPlace rdf:datatype=\"http://purl.org/dc/terms/ISO3166\">JP</dcndl:publicationPlace>\n    <dcterms:date>2016.6</dcterms:date>\n    <dcterms:issued rdf:datatype=\"http://purl.org/dc/terms/W3CDTF\">2016</dcterms:issued>\n    <dcndl:partInformation>\n      <rdf:Description>\n        <dcterms:title>残酷</dcterms:title>\n      </rdf:Description>\n    </dcndl:partInformation>\n    <dcterms:subject rdf:resource=\"http://id.ndl.go.jp/class/ndlc/Y84\"/>\n    <dcterms:subject rdf:resource=\"http://id.ndl.go.jp/class/ndc9/726.1\"/>\n    <dcterms:language rdf:datatype=\"http://purl.org/dc/terms/ISO639-2\">jpn</dcterms:language>\n    <dcndl:price>400円</dcndl:price>\n    <dcterms:extent>1冊 ; 18cm</dcterms:extent>\n    <dcndl:genre>\n      <rdf:Description rdf:about=\"http://id.ndl.go.jp/auth/ndlgft/001347325\">\n        <rdf:value>漫画</rdf:value>\n        <dcndl:transcription>マンガ</dcndl:transcription>\n      </rdf:Description>\n    </dcndl:genre>\n    <dcndl:materialType rdf:resource=\"http://ndl.go.jp/ndltype/Book\" rdfs:label=\"図書\"/>\n    <dcterms:audience>一般</dcterms:audience>\n    <rdfs:seeAlso rdf:resource=\"https://ndlsearch.ndl.go.jp/books/R100000002-I027321240\"/>\n  </dcndl:BibResource>\n</rdf:RDF>",
		"items": [
			{
				"itemType": "book",
				"title": "鬼滅の刃: 残酷",
				"creators": [
					{
						"lastName": "吾峠",
						"firstName": "呼世晴",
						"creatorType": "author"
					}
				],
				"date": "2016-06",
				"ISBN": "9784088807232",
				"language": "jpn",
				"libraryCatalog": "National Diet Library",
				"place": "東京",
				"publisher": "集英社",
				"series": "ジャンプコミックス",
				"volume": "1",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "import",
		"input": "<rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\" xmlns:rdfs=\"http://www.w3.org/2000/01/rdf-schema#\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:dcndl=\"http://ndl.go.jp/dcndl/terms/\" xmlns:foaf=\"http://xmlns.com/foaf/0.1/\" xmlns:owl=\"http://www.w3.org/2002/07/owl#\">\n  <dcndl:BibAdminResource rdf:about=\"https://ndlsearch.ndl.go.jp/books/R100000002-I032497270\">\n    <dcndl:catalogingStatus>C7</dcndl:catalogingStatus>\n    <dcndl:catalogingRule>ncr/2018</dcndl:catalogingRule>\n    <dcterms:description>type : book</dcterms:description>\n    <dcndl:bibRecordCategory>R100000002</dcndl:bibRecordCategory>\n    <dcndl:bibRecordSubCategory>111</dcndl:bibRecordSubCategory>\n    <dcndl:record rdf:resource=\"https://ndlsearch.ndl.go.jp/books/R100000002-I032497270#material\"/>\n  </dcndl:BibAdminResource>\n  <dcndl:BibResource rdf:about=\"https://ndlsearch.ndl.go.jp/books/R100000002-I032497270#material\">\n    <rdfs:seeAlso rdf:resource=\"http://id.ndl.go.jp/jpno/23778044\"/>\n    <rdfs:seeAlso rdf:resource=\"http://id.ndl.go.jp/bib/032497270\"/>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/JPNO\">23778044</dcterms:identifier>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/NDLBibID\">032497270</dcterms:identifier>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/TOHANMARCNO\">34412730</dcterms:identifier>\n    <rdfs:seeAlso rdf:resource=\"http://iss.ndl.go.jp/isbn/9784621307670\"/>\n    <dcterms:identifier rdf:datatype=\"http://ndl.go.jp/dcndl/terms/ISBN\">978-4-621-30767-0</dcterms:identifier>\n    <dcterms:title>Earth for All万人のための地球 : 『成長の限界』から50年ローマクラブ新レポート</dcterms:title>\n    <dc:title>\n      <rdf:Description>\n        <rdf:value>Earth for All万人のための地球 : 『成長の限界』から50年ローマクラブ新レポート</rdf:value>\n        <dcndl:transcription>アース フォー オール バンニン ノ タメ ノ チキュウ : セイチョウ ノ ゲンカイ カラ ゴジュウネン ローマ クラブ シンレポート</dcndl:transcription>\n      </rdf:Description>\n    </dc:title>\n    <dcndl:alternative>\n      <rdf:Description>\n        <rdf:value>EARTH FOR ALL</rdf:value>\n      </rdf:Description>\n    </dcndl:alternative>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/00150187\">\n        <foaf:name>武内, 和彦, 1951-</foaf:name>\n        <dcndl:transcription>タケウチ, カズヒコ, 1951-</dcndl:transcription>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/00280998\">\n        <foaf:name>ローマクラブ</foaf:name>\n        <dcndl:transcription>ローマ クラブ</dcndl:transcription>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/01207274\">\n        <foaf:name>森, 秀行</foaf:name>\n        <dcndl:transcription>モリ, ヒデユキ</dcndl:transcription>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/01068362\">\n        <foaf:name>高橋, 康夫, 公務員</foaf:name>\n        <dcndl:transcription>タカハシ, ヤスオ, コウムイン</dcndl:transcription>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/032567644\">\n        <foaf:name>Dixson-Declève, Sandrine</foaf:name>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/032022014\">\n        <foaf:name>Gaffney, Owen</foaf:name>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/032567668\">\n        <foaf:name>Ghosh, Jayati</foaf:name>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/00987916\">\n        <foaf:name>Randers, Jørgen</foaf:name>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/001298303\">\n        <foaf:name>Rockström, Johan</foaf:name>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dcterms:creator>\n      <foaf:Agent rdf:about=\"http://id.ndl.go.jp/auth/entity/032567720\">\n        <foaf:name>Stoknes, Per Espen</foaf:name>\n      </foaf:Agent>\n    </dcterms:creator>\n    <dc:creator>武内和彦 監訳</dc:creator>\n    <dc:creator>ローマクラブ日本 監修</dc:creator>\n    <dc:creator>森秀行, 高橋康夫 ほか 訳</dc:creator>\n    <dc:creator>S.ディクソン=デクレーブ [ほか] 著</dc:creator>\n    <dcterms:publisher>\n      <foaf:Agent>\n        <foaf:name>丸善出版</foaf:name>\n        <dcndl:transcription>マルゼンシュッパン</dcndl:transcription>\n        <dcndl:location>東京</dcndl:location>\n      </foaf:Agent>\n    </dcterms:publisher>\n    <dcndl:publicationPlace rdf:datatype=\"http://purl.org/dc/terms/ISO3166\">JP</dcndl:publicationPlace>\n    <dcterms:date>2022.11</dcterms:date>\n    <dcterms:issued rdf:datatype=\"http://purl.org/dc/terms/W3CDTF\">2022</dcterms:issued>\n    <dcterms:description>表現種別 : テキスト</dcterms:description>\n    <dcterms:description>機器種別 : 機器不用</dcterms:description>\n    <dcterms:description>キャリア種別 : 冊子</dcterms:description>\n    <dcterms:description>原タイトル: EARTH FOR ALL</dcterms:description>\n    <dcterms:description>索引あり</dcterms:description>\n    <dcterms:subject>\n      <rdf:Description rdf:about=\"http://id.ndl.go.jp/auth/ndlsh/00567712\">\n        <rdf:value>未来論</rdf:value>\n        <dcndl:transcription>ミライロン</dcndl:transcription>\n      </rdf:Description>\n    </dcterms:subject>\n    <dcterms:subject rdf:resource=\"http://id.ndl.go.jp/class/ndlc/EB98\"/>\n    <dcterms:subject rdf:resource=\"http://id.ndl.go.jp/class/ndc10/304\"/>\n    <dcterms:language rdf:datatype=\"http://purl.org/dc/terms/ISO639-2\">jpn</dcterms:language>\n    <dcndl:originalLanguage rdf:datatype=\"http://purl.org/dc/terms/ISO639-2\">eng</dcndl:originalLanguage>\n    <dcndl:price>2400円</dcndl:price>\n    <dcterms:extent>215p ; 21cm</dcterms:extent>\n    <dcndl:materialType rdf:resource=\"http://ndl.go.jp/ndltype/Book\" rdfs:label=\"図書\"/>\n    <dcterms:audience>一般</dcterms:audience>\n    <rdfs:seeAlso rdf:resource=\"https://ndlsearch.ndl.go.jp/books/R100000002-I032497270\"/>\n  </dcndl:BibResource>\n</rdf:RDF>",
		"items": [
			{
				"itemType": "book",
				"title": "Earth for All万人のための地球: 『成長の限界』から50年ローマクラブ新レポート",
				"creators": [
					{
						"lastName": "武内",
						"firstName": "和彦",
						"creatorType": "translator"
					},
					{
						"lastName": "ローマクラブ日本",
						"creatorType": "editor",
						"fieldMode": 1
					},
					{
						"lastName": "森",
						"firstName": "秀行",
						"creatorType": "translator"
					},
					{
						"lastName": "高橋",
						"firstName": "康夫",
						"creatorType": "translator"
					},
					{
						"lastName": "S.ディクソン=デクレーブ",
						"creatorType": "author",
						"fieldMode": 1
					}
				],
				"date": "2022-11",
				"ISBN": "9784621307670",
				"extra": "Original Title: EARTH FOR ALL",
				"language": "jpn",
				"libraryCatalog": "National Diet Library",
				"numPages": "215",
				"place": "東京",
				"publisher": "丸善出版",
				"attachments": [],
				"tags": [
					{
						"tag": "未来論"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
