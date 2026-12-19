{
	"translatorID": "3e54b775-9d22-4b79-8948-2b3718a0debe",
	"label": "LinkedIn Jobs via Tensorust",
	"creator": "Matthew Charles Busel",
	"target": "^https://www\\.linkedin\\.com/jobs/search/?(?:\\?|$)",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-19 23:21:10"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Matthew Charles Busel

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


function detectWeb(doc, url) {
	return getPublicQuery(url) ? 'multiple' : false;
}

function parseURL(value) {
	try {
		return new URL(value);
	}
	catch {
		return false;
	}
}

function getPublicQuery(url) {
	let page = parseURL(url);
	if (!page || page.origin !== 'https://www.linkedin.com' || !/^\/jobs\/search\/?$/.test(page.pathname)) {
		return false;
	}
	let fields = {};
	for (let name of ['keywords', 'location']) {
		let values = page.searchParams.getAll(name);
		if (values.length !== 1) return false;
		let value = values[0].trim();
		if (!value || value.length > 100 || /[\x00-\x1f]/.test(value)) return false;
		fields[name] = value;
	}
	return fields;
}

async function doWeb(doc, url) {
	let fields = getPublicQuery(url);
	if (!fields) return;

	let permission = await Zotero.selectItems({
		fetch: 'Fetch a public job sample using Tensorust (sends the search keywords and location to tools.tensorust.com)',
	});
	if (!permission?.fetch) return;

	let sourceURL = new URL('https://tools.tensorust.com/research-feeds/linkedin-jobs');
	sourceURL.searchParams.set('keywords', fields.keywords);
	sourceURL.searchParams.set('location', fields.location);
	sourceURL.searchParams.set('format', 'json');
	sourceURL.searchParams.set('channel', 'zotero');
	let sample = await requestJSON(sourceURL.href);
	let status = sample.sample_status;
	if (!Array.isArray(sample.items) || !status || status.product !== 'linkedin-jobs'
		|| typeof status.id !== 'string' || !status.id
		|| status.item_count !== sample.items.length || sample.items.length > 10
		|| typeof status.cap_reached !== 'boolean' || !Number.isFinite(Date.parse(status.observed_at))) {
		throw new Error('Invalid public job sample');
	}

	let items = {};
	let jobs = new Map();
	for (let row of sample.items) {
		if (!row || typeof row.id !== 'string' || !/^linkedin:\d+$/.test(row.id)
			|| typeof row.title !== 'string' || !row.title.trim()
			|| typeof row.url !== 'string' || row.sample_id !== status.id
			|| row.product !== status.product || row.observed_at !== status.observed_at) continue;
		let jobURL = parseURL(row.url);
		if (!jobURL || jobURL.origin !== 'https://www.linkedin.com' || !jobURL.pathname.startsWith('/jobs/view/')) continue;
		jobURL.search = '';
		jobURL.hash = '';
		row = { ...row, url: jobURL.href };
		jobs.set(row.id, row);
		items[row.id] = [row.title, row.employer, row.location].filter(value => typeof value === 'string' && value).join(' – ');
	}

	if (!jobs.size) return;
	let selected = await Zotero.selectItems(items);
	if (!selected) return;
	for (let id of Object.keys(selected)) {
		let row = jobs.get(id);
		if (!row) continue;
		let item = new Zotero.Item('webpage');
		item.title = row.title;
		item.url = row.url;
		item.websiteTitle = 'LinkedIn Jobs';
		item.websiteType = 'Job listing';
		if (typeof row.published_at === 'string' && Number.isFinite(Date.parse(row.published_at))) {
			item.date = row.published_at.slice(0, 10);
		}
		item.abstractNote = [row.employer, row.location, row.salary].filter(value => typeof value === 'string' && value).join(' · ');
		item.extra = 'Sample observed: ' + status.observed_at + '\nSample cap reached: ' + (status.cap_reached ? 'Yes' : 'No');
		if (status.cap_reached && typeof status.review_url === 'string') {
			let reportURL = parseURL(status.review_url);
			if (reportURL && reportURL.origin === 'https://tools.tensorust.com' && reportURL.pathname === '/linkedin-jobs') {
				item.extra += '\nSample coverage report: ' + reportURL.href;
			}
		}
		item.complete();
	}
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.linkedin.com/jobs/search/?keywords=software%20engineer&location=United%20States",
		"items": "multiple"
	}
]
/** END TEST CASES **/
