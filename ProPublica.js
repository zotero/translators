{
	"translatorID": "0db77a08-502a-47e0-b7f1-a77eff3b75cd",
	"label": "ProPublica",
	"creator": "Vera de Kok",
	"target": "^https?://(www\\.)?propublica\\.org/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-03 14:21:00"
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


function detectWeb(doc, url) {
	// WordPress body classes: single-post (article), single-pp_podcast
	// (podcast episode), archive (topic, series and people pages)
	let body = doc.body.classList;
	if (body.contains('single-pp_podcast')) {
		return 'podcast';
	}
	else if (body.contains('single-post') && /\/article\/[^/]+/.test(url)) {
		return 'newspaperArticle';
	}
	// Single pages also link to other stories in their sidebars and footers;
	// those are not a list of results
	else if (!body.contains('single') && getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('h2 a[href*="/article/"], h3 a[href*="/article/"], h2 a[href*="/podcast/"], h3 a[href*="/podcast/"]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title || !/\/(?:article|podcast)\/[^/?#]+/.test(href)) continue;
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
		for (let itemURL of Object.keys(items)) {
			await scrape(await requestDocument(itemURL));
		}
	}
	else {
		await scrape(doc, url);
	}
}

function getCreators(doc, isPodcast) {
	// parsely-author lists every credited person, including photographers and
	// graphics editors; the visible byline says which role each one has
	// ("..., graphics by Chris Alcantara"; for podcasts "hosted by Jessica
	// Lussenhop, with reporting by Jake Pearson"). Co-publication credits
	// ("Co-published with The Seattle Times") are not people.
	let byline = ZU.trimInternal(text(doc, '.p-article-meta-1__byline'));
	let creators = [];
	for (let meta of doc.querySelectorAll('meta[name="parsely-author"]')) {
		let name = ZU.trimInternal(meta.content);
		if (!name) continue;
		let before = byline.slice(0, Math.max(byline.indexOf(name), 0));
		let type;
		if (isPodcast) {
			// The reporters are interviewed about their story
			type = /\bhosted\s+by\s+$/i.test(before) ? 'podcaster' : 'guest';
		}
		else {
			let isContributor = /\b(?:graphics|photography|photos?|illustrations?|video|data|design|animation|maps?|art)\s+by\s+$/i.test(before);
			type = isContributor ? 'contributor' : 'author';
		}
		creators.push(ZU.cleanAuthor(name, type));
	}
	let known = new Set(creators.map(c => (c.firstName + ' ' + c.lastName).trim().toLowerCase()));
	for (let name of getCreditLineNames(doc).concat(getContributorListNames(doc))) {
		if (known.has(name.toLowerCase())) continue;
		known.add(name.toLowerCase());
		creators.push(ZU.cleanAuthor(name, 'contributor'));
	}
	return creators;
}

// The credit line at the end of the article names further contributors, not
// all of them linked: "Ellis Simani contributed data analysis. Illustrations
// by Simone Noronha for ProPublica. Design by Allen Tan." or "Sarahbeth Maney
// of ProPublica and Mike Reicher and Lulu Ramadan of The Seattle Times
// contributed reporting."
function getCreditLineNames(doc) {
	let names = [];
	let line = ZU.trimInternal(text(doc, '.wp-block-propublica-note--contributor-line'));
	// Split into sentences, but not after initials ("Jodi S. Cohen")
	for (let sentence of line.split(/(?<=[a-z]{2}|\))\.\s+/)) {
		sentence = sentence.replace(/\.$/, '');
		let list;
		let match = sentence.match(/^(.+?)\s+contributed\b/);
		if (match) {
			list = match[1];
		}
		else if ((match = sentence.match(/^[\w\s]+?\bby\s+(.+)$/i))) {
			list = match[1];
		}
		if (!list) continue;
		for (let name of list.split(/\s*,\s*(?:and\s+)?|\s+and\s+/)) {
			// "of The Seattle Times", "for ProPublica"
			name = name.replace(/\s+(?:of|for|from|at)\s+[A-Z].*$/, '').trim();
			if (name && name.split(/\s+/).length <= 5) {
				names.push(name);
			}
		}
	}
	return names;
}

// Podcast episodes have a "Contributors" list instead: "Producer: Sabby
// Robinson", "Fact-checking: Darya Marchenkova". Music credits are for the
// licensed tracks ("Additional music: Epidemic Sound"), not the episode.
function getContributorListNames(doc) {
	let names = [];
	for (let group of doc.querySelectorAll('.wp-block-propublica-contributor-group')) {
		if (/music/i.test(text(group, '.wp-block-propublica-contributor-group__role'))) continue;
		for (let profile of group.querySelectorAll('.wp-block-propublica-contributor-profile')) {
			for (let name of ZU.trimInternal(profile.textContent).split(/\s+and\s+/)) {
				if (name) names.push(name);
			}
		}
	}
	return names;
}

// The page itself does not give the episode length; the Spotify player it
// embeds does, in milliseconds
async function getRunningTime(doc) {
	let episodeID = attr(doc, '.wp-block-propublica-spotify-podcast-player', 'data-episode-id');
	if (!episodeID) return null;
	try {
		let html = await requestText('https://open.spotify.com/embed/episode/' + encodeURIComponent(episodeID));
		let ms = html.match(/"duration":(\d+)/);
		if (!ms) return null;
		let seconds = Math.round(ms[1] / 1000);
		let pad = n => String(n).padStart(2, '0');
		let hours = Math.floor(seconds / 3600);
		let minutes = Math.floor(seconds / 60) % 60;
		return (hours ? hours + ':' + pad(minutes) : minutes) + ':' + pad(seconds % 60);
	}
	catch (e) {
		Zotero.debug('ProPublica: could not get running time: ' + e);
		return null;
	}
}

async function scrape(doc, url = doc.location.href) {
	let translator = Zotero.loadTranslator('web');
	translator.setTranslator('951c027d-74ac-47d4-a107-9c3069ab7b48'); // Embedded Metadata
	translator.setDocument(doc);

	let isPodcast = doc.body.classList.contains('single-pp_podcast');
	let runningTime = isPodcast ? await getRunningTime(doc) : null;
	translator.setHandler('itemDone', (_obj, item) => {
		item.language = 'en-US';
		item.url = attr(doc, 'link[rel="canonical"]', 'href') || url;
		// Local (US Eastern) publication time, with offset
		let published = attr(doc, 'meta[name="parsely-pub-date"]', 'content')
			|| attr(doc, 'meta[property="article:published_time"]', 'content');
		let date = published ? ZU.strToISO(published) : item.date;
		let tags = attr(doc, 'meta[name="parsely-tags"]', 'content').split(',');
		// The series label above the headline ("By Faith Alone")
		let series = tags.find(tag => tag.startsWith('series:'));
		series = series && series.slice('series:'.length);

		if (isPodcast) {
			item.itemType = 'podcast';
			delete item.publicationTitle;
			delete item.date;
			// og:title adds a "Podcast: " prefix
			item.title = ZU.trimInternal(text(doc, 'h1'))
				|| attr(doc, 'meta[property="og:title"]', 'content').replace(/^Podcast:\s*/, '')
				|| item.title;
			if (series) {
				item.seriesTitle = series;
			}
			if (runningTime) {
				item.runningTime = runningTime;
			}
			// The podcast item type has no date field; citeproc reads this
			if (date) {
				item.extra = (item.extra ? item.extra + '\n' : '') + 'Issued: ' + date;
			}
		}
		else {
			item.itemType = 'newspaperArticle';
			item.publicationTitle = 'ProPublica';
			item.title = attr(doc, 'meta[property="og:title"]', 'content') || item.title;
			item.date = date;
			if (series) {
				item.section = series;
			}
		}

		// The story's "Republish" box: "Creative Commons License (CC BY-NC-ND 3.0)"
		let license = doc.querySelector('.wp-block-propublica-republish-link__modal-license a[rel="license"], a[rel="license"][href*="creativecommons.org"]');
		if (license) {
			let name = ZU.trimInternal(license.textContent).match(/\((CC [^)]+)\)/);
			item.rights = name ? name[1] : license.href;
		}

		// Podcast pages have no meta description, only the visible dek
		if (!item.abstractNote) {
			item.abstractNote = ZU.trimInternal(text(doc, '.p-opener__dek')) || undefined;
		}

		let creators = getCreators(doc, isPodcast);
		if (creators.length) {
			item.creators = creators;
		}
		item.tags = [];
		for (let tag of tags) {
			if (tag.startsWith('topic:')) {
				item.tags.push({ tag: tag.slice('topic:'.length) });
			}
		}
		item.complete();
	});

	await translator.translate();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.propublica.org/article/draftkings-sports-gambling-problem-vip-fanduel",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "I Deliberately Bet Like a Problem Gambler. DraftKings Made Me a VIP.",
				"creators": [
					{
						"firstName": "Jake",
						"lastName": "Pearson",
						"creatorType": "author"
					},
					{
						"firstName": "Chris",
						"lastName": "Alcantara",
						"creatorType": "contributor"
					},
					{
						"firstName": "Ellis",
						"lastName": "Simani",
						"creatorType": "contributor"
					},
					{
						"firstName": "Simone",
						"lastName": "Noronha",
						"creatorType": "contributor"
					},
					{
						"firstName": "Allen",
						"lastName": "Tan",
						"creatorType": "contributor"
					},
					{
						"firstName": "Shoshana",
						"lastName": "Gordon",
						"creatorType": "contributor"
					}
				],
				"date": "2026-09-26",
				"abstractNote": "Amid growing public health concerns, operators like DraftKings have touted “responsible gaming” tools and prompts. But as I went off the deep end, I found they were no match for the incentives and product design pushing me to keep going.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"rights": "CC BY-NC-ND 3.0",
				"section": "The Big Gamble",
				"url": "https://www.propublica.org/article/draftkings-sports-gambling-problem-vip-fanduel",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Sports"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/general-dynamics-artillery-factory-failed",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Fiasco in the Factory: Taxpayers Funded a $533 Million Artillery Plant That Made Nothing",
				"creators": [
					{
						"firstName": "Jesse",
						"lastName": "Coburn",
						"creatorType": "author"
					},
					{
						"firstName": "Alex",
						"lastName": "Mierjeski",
						"creatorType": "contributor"
					},
					{
						"firstName": "Jeff",
						"lastName": "Ernsthausen",
						"creatorType": "contributor"
					}
				],
				"date": "2026-08-12",
				"abstractNote": "General Dynamics opened a Texas factory to churn out artillery shells for Ukraine, but the machines kept breaking. Robot arms smashed into things. Hunks of metal crashed to the floor. There was even a real-life dumpster fire.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"rights": "CC BY-NC-ND 3.0",
				"shortTitle": "Fiasco in the Factory",
				"url": "https://www.propublica.org/article/general-dynamics-artillery-factory-failed",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Military"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/military-defense-spending-budget-series",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "The $1 Trillion Black Box",
				"creators": [
					{
						"firstName": "Jesse",
						"lastName": "Coburn",
						"creatorType": "author"
					},
					{
						"firstName": "Ruth",
						"lastName": "Talbot",
						"creatorType": "author"
					}
				],
				"date": "2026-08-19",
				"abstractNote": "The U.S. military budget is vast and opaque. Projects touted as engineering marvels end up facing years of delays and ballooning costs. ProPublica has launched a series to report on the Pentagon’s spending.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"rights": "CC BY-NC-ND 3.0",
				"url": "https://www.propublica.org/article/military-defense-spending-budget-series",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Military"
					},
					{
						"tag": "Trump Administration"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/followers-of-christ-oregon-city-evelyn-marshall-phillips",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "A Newborn Died in a Faith-Healing Sect. The State — and One Ex-Believer — Stepped in to Save Her Twin.",
				"creators": [
					{
						"firstName": "Noelle",
						"lastName": "Crombie",
						"creatorType": "author"
					},
					{
						"firstName": "Beth",
						"lastName": "Nakamura",
						"creatorType": "contributor"
					}
				],
				"date": "2026-11-11",
				"abstractNote": "The stories of Evelyn and Marshall Phillips offer a rare view into the Followers of Christ — and reveal both the power and limits of Oregon’s efforts to compel parents to seek medical care for their children.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"rights": "CC BY-NC-ND 3.0",
				"section": "By Faith Alone",
				"url": "https://www.propublica.org/article/followers-of-christ-oregon-city-evelyn-marshall-phillips",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Health Care"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/walter-white-faith-healing-oregon",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Prophecy, Scorn and a Rejection of This World: The Forbidding Vision of a Faith-Healing Preacher",
				"creators": [
					{
						"firstName": "Noelle",
						"lastName": "Crombie",
						"creatorType": "author"
					}
				],
				"date": "2026-11-11",
				"abstractNote": "Before he died years ago, Walter White led an Oregon offshoot of the Followers of Christ, shaping everything from members’ insular worldview to their sexual practices. No one ever succeeded him, leaving the sect all the more reliant on his teachings.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"rights": "CC BY-NC-ND 3.0",
				"section": "By Faith Alone",
				"shortTitle": "Prophecy, Scorn and a Rejection of This World",
				"url": "https://www.propublica.org/article/walter-white-faith-healing-oregon",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/shrub-oak-international-school-lawsuit-washington-state-autism",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Neglect at Boarding School for Autistic Youth Left a Student With Vision Loss, Lawsuit Alleges",
				"creators": [
					{
						"firstName": "Jodi S.",
						"lastName": "Cohen",
						"creatorType": "author"
					},
					{
						"firstName": "Jennifer Smith",
						"lastName": "Richards",
						"creatorType": "author"
					},
					{
						"firstName": "Sarahbeth",
						"lastName": "Maney",
						"creatorType": "contributor"
					},
					{
						"firstName": "Mike",
						"lastName": "Reicher",
						"creatorType": "contributor"
					},
					{
						"firstName": "Lulu",
						"lastName": "Ramadan",
						"creatorType": "contributor"
					}
				],
				"date": "2024-07-26",
				"abstractNote": "Washington education officials have told public districts in the state not to send new students to Shrub Oak International School in New York, citing ProPublica’s reporting and a visit to the campus.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"rights": "CC BY-NC-ND 3.0",
				"section": "Inside Shrub Oak",
				"url": "https://www.propublica.org/article/shrub-oak-international-school-lawsuit-washington-state-autism",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Education"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/podcast/sports-gambling-problem-draftkings-experiment",
		"items": [
			{
				"itemType": "podcast",
				"title": "We Gambled Away $10K on DraftKings … on Purpose",
				"creators": [
					{
						"firstName": "Jessica",
						"lastName": "Lussenhop",
						"creatorType": "podcaster"
					},
					{
						"firstName": "Jake",
						"lastName": "Pearson",
						"creatorType": "guest"
					},
					{
						"firstName": "Sabby",
						"lastName": "Robinson",
						"creatorType": "contributor"
					}
				],
				"abstractNote": "Sports betting apps say they don’t want to profit off of compulsive bettors and that they have guardrails to prevent that. But do they work? Reporter Jake Pearson posed as a problem gambler for 10 weeks to put them to the test.",
				"extra": "Issued: 2026-11-23",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"runningTime": "49:29",
				"seriesTitle": "Paper Trail",
				"url": "https://www.propublica.org/podcast/sports-gambling-problem-draftkings-experiment",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Sports"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/podcast/forever-chemicals-pfas-pfos-3m-secret-kris-hansen",
		"items": [
			{
				"itemType": "podcast",
				"title": "How the Planet-Altering Disaster of “Forever Chemicals” Was Kept Secret",
				"creators": [
					{
						"firstName": "Jessica",
						"lastName": "Lussenhop",
						"creatorType": "podcaster"
					},
					{
						"firstName": "Sharon",
						"lastName": "Lerner",
						"creatorType": "guest"
					},
					{
						"firstName": "Gabrielle",
						"lastName": "Berbey",
						"creatorType": "contributor"
					},
					{
						"firstName": "Julia",
						"lastName": "Longoria",
						"creatorType": "contributor"
					},
					{
						"firstName": "Darya",
						"lastName": "Marchenkova",
						"creatorType": "contributor"
					}
				],
				"abstractNote": "3M knew that harmful “forever chemicals” had seeped into people’s blood decades ago and continued making them. A former company scientist helped reporter Sharon Lerner understand how a global environmental crisis was kept under wraps.",
				"extra": "Issued: 2026-09-03",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"runningTime": "46:31",
				"seriesTitle": "Paper Trail",
				"url": "https://www.propublica.org/podcast/forever-chemicals-pfas-pfos-3m-secret-kris-hansen",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Climate and Environment"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/series/paper-trail",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/topics/education",
		"items": "multiple"
	}
]
/** END TEST CASES **/
