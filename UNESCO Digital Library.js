{
	"translatorID": "063ebb90-29ab-4960-a26d-61d33d24847f",
	"label": "UNESCO Digital Library",
	"creator": "Pranesh Prakash",
	"target": "^https?://unesdoc\\.unesco\\.org/ark:/48223/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-08 13:12:01"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Pranesh Prakash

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


const API_BASE = 'https://unesdoc.unesco.org/in/rest/api';

// Item (notice) pages are React-rendered with stable metadata hooks:
// - Dublin Core <meta name="dc.*"> tags (react-helmet)
// - labelled rows: div.meta-label ("Corporate author:", …) + div.meta-values
// The full-text PDF id comes from the documentViewer iframe or, failing
// that, the (unauthenticated) documentPlaylistById endpoint. The other
// JSON endpoints (resolveArk, notice) need a per-request auth signature
// the page JS computes, so they are unusable from a translator.

function detectWeb(doc, url) {
	if (/\/ark:\/48223\/[a-z]*\d+/i.test(url)) {
		// Item (notice) page. The real item type (book vs report) is only
		// known after reading the page metadata, so report is a placeholder.
		return 'report';
	}
	// No 'multiple': listing pages (/query…) are client-rendered and the
	// per-item metadata API needs a per-request auth signature, so result
	// URLs cannot be turned into items without opening each page.
	return false;
}

async function doWeb(doc, url) {
	await scrape(doc, url);
}

// Metadata comes from the rendered page (Dublin Core meta tags + labelled
// .meta-label/.meta-values rows); the full-text PDF id comes from the
// documentViewer iframe, falling back to the (unauthenticated)
// documentPlaylistById endpoint.
async function scrape(doc, url = doc.location.href) {
	// Value of the labelled metadata row, e.g. labelText('Document code:')
	function labelText(label) {
		let rows = doc.querySelectorAll('div.meta-label');
		for (let row of rows) {
			if (ZU.trimInternal(row.textContent).replace(/:$/, '') != label) continue;
			let values = row.nextElementSibling;
			if (!values) return '';
			// Strip the trailing facet count ("… [16591]") from linked values
			return ZU.trimInternal(values.textContent).replace(/\s*\[\d+\]\s*$/, '');
		}
		return '';
	}

	// Linked values of a labelled row (facet counts live in separate
	// spans, so anchor texts are clean), e.g. corporate/person authors
	function labelLinks(label) {
		let out = [];
		let rows = doc.querySelectorAll('div.meta-label');
		for (let row of rows) {
			if (ZU.trimInternal(row.textContent).replace(/:$/, '') != label) continue;
			let values = row.nextElementSibling;
			if (!values) break;
			for (let a of values.querySelectorAll('a[data-display="rebound"]')) {
				let text = ZU.trimInternal(a.textContent);
				if (text) out.push(text);
			}
			break;
		}
		return out;
	}

	function metaContent(name) {
		let out = [];
		for (let m of doc.querySelectorAll(`meta[name="${name}"]`)) {
			let c = (m.getAttribute('content') || '').trim();
			if (c) out.push(c);
		}
		return out;
	}

	let h1 = doc.querySelector('h1');
	let title = (h1 && ZU.trimInternal(h1.textContent))
		|| metaContent('dc.title')[0];
	if (!title) return;

	let docType = labelText('Type of document');
	let itemType = /^\s*books?\s*$/i.test(docType || '') ? 'book' : 'report';
	let item = new Zotero.Item(itemType);

	item.title = title;
	item.date = labelText('Year of publication') || metaContent('dc.date')[0];
	item.language = labelText('Language');
	item.url = url.split(/[?#]/)[0];
	item.libraryCatalog = 'UNESCO Digital Library';
	let licence = labelText('Licence type');
	if (licence) item.rights = licence;
	for (let tag of metaContent('dc.subject')) item.tags.push({ tag });

	if (itemType == 'report') {
		let code = labelText('Document code');
		if (code) item.reportNumber = code;
		if (docType) item.reportType = docType;
	}
	let collation = labelText('Collation');
	let pages = collation.match(/(\d[\d\s.,]*)\s*pages?/i);
	if (pages) {
		let num = pages[1].replace(/[\s.,]/g, '');
		if (itemType == 'report') item.pages = num;
		else item.numPages = num;
	}

	// Persons ("Last, First [role]") first, then corporate bodies
	for (let person of labelLinks('Person as author')) {
		let role = 'author';
		let roleMatch = person.match(/\[([^\]]+)\]\s*$/);
		if (roleMatch) {
			let r = roleMatch[1].toLowerCase();
			if (['author', 'contributor', 'editor', 'translator'].includes(r)) role = r;
			person = person.slice(0, roleMatch.index).trim();
		}
		let creator = ZU.cleanAuthor(person, role, true);
		if (creator && (creator.firstName || creator.lastName)) item.creators.push(creator);
	}
	for (let corp of labelLinks('Corporate author')) {
		item.creators.push({ lastName: corp, fieldMode: 1, creatorType: 'author' });
	}

	// Full-text PDF (watermarked official copy): the documentViewer
	// iframe embeds the attachment id; fall back to the public
	// documentPlaylistById endpoint (record id = p::usmarcdef_<n>[edition])
	let pdfURL = pdfURLFromViewer(doc);
	if (!pdfURL) pdfURL = await pdfURLFromPlaylist(url);
	if (pdfURL) {
		item.attachments.push({
			title: 'Full Text PDF',
			mimeType: 'application/pdf',
			url: pdfURL
		});
	}

	item.complete();
}

// e.g. …/documentViewer.xhtml?…&file=/in/rest/annotationSVC/
// DownloadWatermarkedAttachment/attach_import_<…>?_%3D394518eng.pdf&…
function pdfURLFromViewer(doc) {
	let frame = doc.querySelector('iframe[src*="documentViewer.xhtml"]');
	if (!frame) return '';
	let m = (frame.getAttribute('src') || '').match(/file=(\/in\/rest\/annotationSVC\/DownloadWatermarkedAttachment\/[^&]+)/);
	if (!m) return '';
	return 'https://unesdoc.unesco.org' + decodeURIComponent(m[1]).replace(/%3D/i, '=');
}

async function pdfURLFromPlaylist(pageURL) {
	let m = pageURL.match(/\/ark:\/48223\/pf(\d+)(_[a-z]{3})?/i);
	if (!m) return '';
	let recordID = `p::usmarcdef_${m[1]}${m[2] || ''}`;
	try {
		let playlist = await requestJSON(
			`${API_BASE}/documentPlaylistById?id=${encodeURIComponent(recordID)}&multiple=true&multilingual=true`
		);
		let src = (playlist && playlist.sources || [])[0];
		if (!src || !src.Document) return '';
		return 'https://unesdoc.unesco.org/in/rest/annotationSVC/DownloadWatermarkedAttachment/'
			+ `${src.Document}?_=${encodeURIComponent(src.DocumentFileName || 'fulltext.pdf')}`;
	}
	catch (e) {
		Zotero.debug('UNESCO Digital Library: no PDF playlist, saving without attachment');
		return '';
	}
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://unesdoc.unesco.org/ark:/48223/pf0000394518",
		"items": [
			{
				"itemType": "report",
				"creators": [
					{
						"firstName": "Stefaan",
						"lastName": "Verhulst",
						"creatorType": "author"
					},
					{
						"firstName": "Leona",
						"lastName": "Verdadero",
						"creatorType": "contributor"
					},
					{
						"lastName": "UNESCO",
						"fieldMode": 1,
						"creatorType": "author"
					},
					{
						"lastName": "Working Group on Data Governance",
						"fieldMode": 1,
						"creatorType": "author"
					},
					{
						"lastName": "International Telecommunication Union",
						"fieldMode": 1,
						"creatorType": "author"
					},
					{
						"lastName": "United Nations Development Programme",
						"fieldMode": 1,
						"creatorType": "author"
					},
					{
						"lastName": "African Union",
						"fieldMode": 1,
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [
					{
						"tag": "Data collection"
					},
					{
						"tag": "Data exchange"
					},
					{
						"tag": "Data processing"
					},
					{
						"tag": "Data protection"
					},
					{
						"tag": "Governance"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"title": "Data governance toolkit: navigating data in the digital age",
				"date": "2025",
				"language": "English",
				"url": "https://unesdoc.unesco.org/ark:/48223/pf0000394518",
				"libraryCatalog": "UNESCO Digital Library",
				"rights": "CC BY-SA 3.0 IGO",
				"reportNumber": "CI/DIT/2025/DT/01",
				"reportType": "programme and meeting document",
				"pages": "90",
				"shortTitle": "Data governance toolkit"
			}
		]
	}
]
/** END TEST CASES **/
