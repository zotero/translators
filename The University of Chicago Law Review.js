{
	"translatorID": "ab433d98-cc17-4632-b3c0-902e47852af9",
	"label": "The University of Chicago Law Review",
	"creator": "Pranesh Prakash",
	"target": "^https?://lawreview\\.uchicago\\.edu/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-08 09:37:49"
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


function detectWeb(doc, _url) {
	// Full publication page (article/essay/note). The homepage and listing
	// pages only contain teaser nodes, never a --view-mode-full publication.
	if (doc.querySelector('article.node--type-publication.node--view-mode-full')) {
		return 'journalArticle';
	}
	if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('article.node--type-publication a[rel="bookmark"][href]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title) continue;
		// Related-post teasers on a publication page link elsewhere on the site;
		// keep only archive publications.
		if (!/\/(?:online|print)-archive\/[^/]+\/?$/.test(href)) continue;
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
			await scrape(await requestDocument(itemURL), itemURL);
		}
	}
	else {
		await scrape(doc, url);
	}
}

function scrape(doc, url = doc.location.href) {
	let root = doc.querySelector('article.node--type-publication.node--view-mode-full');
	if (!root) root = doc;

	let item = new Zotero.Item('journalArticle');
	item.url = url;

	// Only the publication's own header: related-post teasers are nested inside
	// the same <article>, so unscoped selectors pick up their authors and tags.
	let header = root.querySelector(':scope > header') || root;

	let title = header.querySelector('h1 .field--name-title, h1');
	if (title) item.title = ZU.trimInternal(title.textContent);

	for (let author of header.querySelectorAll('.field--name-field-authors .author--name')) {
		let name = ZU.trimInternal(author.textContent);
		if (name) item.creators.push(ZU.cleanAuthor(name, 'author'));
	}

	let date = header.querySelector('time[datetime]') || doc.querySelector('time[datetime]');
	if (date) item.date = ZU.strToISO(date.getAttribute('datetime') || date.textContent);

	let online = /online/i.test(fieldText(header, '.field--name-field-online-or-print'));
	item.publicationTitle = online
		? 'The University of Chicago Law Review Online'
		: 'The University of Chicago Law Review';

	// Print issues are labelled "Volume 93.8" (volume 93, issue 8); older
	// issues just carry "87.1".
	let issue = ZU.trimInternal(fieldText(header, '.field--name-field-issue-number'));
	let m = issue.match(/(\d+)\s*\.\s*(\d+)/) || issue.match(/volume\s+(\d+)\s+issue\s+(\d+)/i);
	if (m) {
		item.volume = m[1];
		item.issue = m[2];
	}
	else if ((m = issue.match(/(\d+)/))) {
		item.volume = m[1];
	}

	// Online essays have no abstract field; fall back to the page description.
	let abstract = root.querySelector('.field--name-field-abstract');
	if (abstract) {
		let clone = abstract.cloneNode(true);
		for (let junk of clone.querySelectorAll('a.btn-filled, .btn-filled, script, style')) {
			junk.remove();
		}
		item.abstractNote = ZU.trimInternal(clone.textContent);
	}
	if (!item.abstractNote) {
		let desc = doc.querySelector('meta[name="description"], meta[property="og:description"]');
		if (desc && desc.content) item.abstractNote = ZU.trimInternal(desc.content);
	}

	for (let tag of root.querySelectorAll('.pub-footer-wrap .pub-tags a[href]')) {
		let name = ZU.trimInternal(tag.textContent);
		if (name && !item.tags.includes(name)) item.tags.push(name);
	}

	let pdf = root.querySelector(
		'.field--name-field-pdf-download a[href$=".pdf"], .field--name-field-link-pdf a[href$=".pdf"]'
	);
	if (pdf) {
		item.attachments.push({
			title: 'Full Text PDF',
			url: pdf.href,
			mimeType: 'application/pdf'
		});
	}

	item.complete();
}

function fieldText(node, selector) {
	let el = node.querySelector(selector);
	return el ? el.textContent : '';
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://lawreview.uchicago.edu/online-archive/plagiarism-copyright-and-ai",
		"items": [
			{
				"itemType": "journalArticle",
				"creators": [
					{
						"firstName": "Mark A.",
						"lastName": "Lemley",
						"creatorType": "author"
					},
					{
						"firstName": "Lisa Larrimore",
						"lastName": "Ouellette",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [
					{
						"tag": "Copyright"
					},
					{
						"tag": "Copyright Law"
					},
					{
						"tag": "Intellectual Property"
					},
					{
						"tag": "Technology"
					},
					{
						"tag": "Technology and Law"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"url": "https://lawreview.uchicago.edu/online-archive/plagiarism-copyright-and-ai",
				"title": "Plagiarism, Copyright, and AI",
				"date": "2025-10-24",
				"publicationTitle": "The University of Chicago Law Review Online",
				"abstractNote": "Critics of generative AI often describe it as a “plagiarism machine.” They may be right, though not in the sense they mean. With rare exceptions, generative AI doesn’t just copy someone else’s creative expression, producing outputs that infringe copyright. But it does get its ideas from somewhere. And it’s quite bad at identifying the source of those ideas. That means that students (and professors, and lawyers, and journalists) who use AI to produce their work generally aren’t engaged in copyright infringement. But they are often passing someone else’s work off as their own, whether or not they know it. While plagiarism is a problem in academic work generally, AI makes it much worse because authors who use AI may be unknowingly taking the ideas and words of someone else. Disclosing that the authors used AI isn’t a sufficient solution to the problem because the people whose ideas are being used don’t get credit for those ideas. Whether or not a declaration that “AI came up with my ideas” is plagiarism, failing to make a good-faith effort to find the underlying sources is a bad academic practice. We argue that AI plagiarism isn’t—and shouldn’t be—illegal. But it is still a problem in many contexts, particularly academic work, where proper credit is an essential part of the ecosystem. We suggest best practices to align academic and other writing with good scholarly norms in the AI environment.",
				"libraryCatalog": "The University of Chicago Law Review"
			}
		]
	},
	{
		"type": "web",
		"url": "https://lawreview.uchicago.edu/print-archive/network-theory-patentability",
		"items": [
			{
				"itemType": "journalArticle",
				"creators": [
					{
						"firstName": "Laura G.",
						"lastName": "Pedraza-Fariña",
						"creatorType": "author"
					},
					{
						"firstName": "Ryan",
						"lastName": "Whalen",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"url": "https://lawreview.uchicago.edu/print-archive/network-theory-patentability",
				"title": "A Network Theory of Patentability",
				"date": "2020-01-06",
				"publicationTitle": "The University of Chicago Law Review",
				"volume": "87",
				"issue": "1",
				"abstractNote": "Patent law is built upon a fundamental premise: only significant inventions receive patent protection while minor improvements remain in the public domain. This premise is indispensable for maintaining an optimal balance between incentivizing new innovation and providing public access to existing innovation. Despite its importance, the doctrine that performs this gatekeeping role—nonobviousness—has long remained indeterminate and vague. Judicial opinions have struggled to articulate both what makes an invention significant (or nonobvious) and how to measure nonobviousness in specific cases. These difficulties are due in large part to the existence of two clashing theoretical frameworks, cognitive and economic, that have vied for prominence in justifying nonobviousness. Neither framework, however, has generated doctrinal tests that can be easily and consistently applied. This Article draws on a novel approach—network theory—to answer both the conceptual question (what is a nonobvious invention?) and the measurement question (how do we determine nonobviousness in specific cases?). First, it shows that what is missing in current conceptual definitions of nonobviousness is an underlying theory of innovation. It then supplies this missing piece. Building upon insights from network science, we model innovation as a process of search and recombination of existing knowledge. Distant searches that combine disparate or weakly connected portions of social and information networks tend to produce high-impact, new ideas that open novel innovation trajectories. Distant searches also tend to be costly and risky. In contrast, local searches tend to result in incremental innovation that is more routine, less costly, and less risky. From a network theory perspective, then, the goal of nonobviousness should be to reward, and therefore to incentivize, those risky distant searches and recombinations that produce the most socially significant innovations. By emphasizing factors specific to the structure of innovation—namely, the risks and costs of the search and recombination process—a network approach complements and deepens current economic understandings of nonobviousness. Second, based on our network theory of innovation, we develop an empirical, algorithmic measure of patentability—what we term a patent’s “network nonobviousness score” (NNOS). We harness data from US patent records to calculate the distance between the technical knowledge areas recombined in any given invention (or patent), allowing us to assign each patent a specific NNOS. We propose a doctrinal framework that incorporates an invention’s NNOS to nonobviousness determinations both at the examination phase and during patent litigation. Our use of network science to develop a legal algorithm is a methodological innovation in law, with implications for broader debates about computational law. We illustrate how differences in algorithm design can lead to different nonobviousness outcomes, and discuss how to mitigate the negative impact of black box algorithms.",
				"libraryCatalog": "The University of Chicago Law Review"
			}
		]
	},
	{
		"type": "web",
		"url": "https://lawreview.uchicago.edu/online-archive",
		"items": "multiple"
	}
]
/** END TEST CASES **/
