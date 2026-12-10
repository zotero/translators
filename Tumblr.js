{
	"translatorID": "552cdac3-f130-4763-a88e-8e74b92dcb1b",
	"label": "Tumblr",
	"creator": "febrezo",
	"target": "^https?://[^/]+\\.tumblr\\.com/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-10 17:00:36"
}

/*
	Tumblr Translator
	Copyright (C) 2020 Félix Brezo, felixbrezo@gmail.com
	
	This program is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.
	
	This program is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
	GNU General Public License for more details.
	
	You should have received a copy of the Affero GNU General Public License
	along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/

// www.tumblr.com/<blog>/<id> (current default) or <blog>.tumblr.com/post/<id> (themed blogs)
function getPostInfo(url) {
	let m = url.match(/^https?:\/\/www\.tumblr\.com\/(?:blog\/view\/)?([\w-]+)\/(\d+)/)
		|| url.match(/^https?:\/\/([\w-]+)\.tumblr\.com\/post\/(\d+)/);
	if (!m || m[1] == 'www') return null;
	return { blogName: m[1], id: m[2] };
}

function detectWeb(doc, url) {
	if (getPostInfo(url)) {
		return 'blogPost';
	}
	if (/^https?:\/\/www\./.test(url)) {
		return false;
	}
	if (url.includes('/search/') && getSearchResults(doc, true)) {
		return 'multiple';
	}
	return 'webpage';
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('#posts article');
	for (let row of rows) {
		let href = attr(row, 'a.post-notes', 'href');
		let title = ZU.trimInternal(text(row, '.body-text p') || text(row, 'a.tag-link'));
		if (!href || !title) continue;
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
			await scrape(null, url);
		}
	}
	else {
		await scrape(doc, url);
	}
}

function findPostInState(doc, id) {
	let json = doc && text(doc, 'script#___INITIAL_STATE___');
	if (!json) return null;
	let objects = JSON.parse(json).PeeprRoute?.initialTimeline?.objects || [];
	return objects.find(o => o.objectType == 'post' && o.idString == id) || null;
}

async function getPost(doc, { blogName, id }) {
	// The www.tumblr.com permalink page embeds the post as JSON. The live page
	// may be a themed blog or a stale SPA state, so load the permalink if needed.
	let post = findPostInState(doc, id);
	if (!post) {
		let permalinkDoc = await requestDocument(`https://www.tumblr.com/${blogName}/${id}`);
		post = findPostInState(permalinkDoc, id);
	}
	return post;
}

async function scrape(doc, url = doc.location.href) {
	let info = getPostInfo(url);
	if (!info) {
		scrapeWebpage(doc, url);
		return;
	}
	let post = await getPost(doc, info);
	let item = new Zotero.Item('blogPost');
	item.creators.push({ lastName: info.blogName, creatorType: 'author', fieldMode: 1 });
	item.websiteType = 'Tumblr';
	item.url = url.replace(/[?#].*/, '');
	if (post) {
		let content = post.content.length ? post.content : (post.trail[0]?.content || []);
		let textBlocks = content.filter(block => block.type == 'text' && block.text);
		let heading = textBlocks.find(block => /^heading/.test(block.subtype));
		item.title = (heading || textBlocks[0])?.text || post.summary;
		item.blogTitle = post.blog?.title || post.blogName;
		item.date = ZU.strToISO(post.date);
		for (let tag of post.tags || []) {
			item.tags.push({ tag });
		}
	}
	else if (doc) {
		item.title = attr(doc, 'meta[property="og:title"]', 'content') || doc.title;
		item.blogTitle = attr(doc, 'meta[property="og:site_name"]', 'content');
	}
	if (!item.title) {
		item.title = `Post by ${info.blogName}`;
	}
	item.title = ZU.trimInternal(item.title);
	item.attachments.push({
		title: 'Snapshot',
		mimeType: 'text/html',
		url: item.url
	});
	item.complete();
}

function scrapeWebpage(doc, url) {
	let item = new Zotero.Item('webpage');
	item.title = text(doc, 'title');
	item.websiteTitle = attr(doc, 'meta[name="description"]', 'content');
	item.creators.push({ lastName: new URL(url).hostname.split('.')[0], creatorType: 'author', fieldMode: 1 });
	item.websiteType = 'Tumblr';
	item.url = url;
	item.attachments.push({
		title: 'Snapshot',
		mimeType: 'text/html',
		document: doc
	});
	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://montereybayaquarium.tumblr.com/search/turtle",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.tumblr.com/blogdeprogramacion/167688373297/c%C3%B3mo-integrar-opencv-y-python-en-windows",
		"items": [
			{
				"itemType": "blogPost",
				"title": "¿Cómo integrar OpenCV y Python en Windows?",
				"creators": [
					{
						"lastName": "blogdeprogramacion",
						"creatorType": "author",
						"fieldMode": 1
					}
				],
				"date": "2017-11-19",
				"blogTitle": "Blog de Programacion y Tecnologia",
				"url": "https://www.tumblr.com/blogdeprogramacion/167688373297/c%C3%B3mo-integrar-opencv-y-python-en-windows",
				"websiteType": "Tumblr",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "instalar"
					},
					{
						"tag": "integrar"
					},
					{
						"tag": "opencv"
					},
					{
						"tag": "python"
					},
					{
						"tag": "windows"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://montereybayaquarium.tumblr.com/post/821688639483428864/moon-jellies-are-more-than-pretty-faceless",
		"items": [
			{
				"itemType": "blogPost",
				"title": "🪼🌙 Moon jellies are more than pretty faceless beauties—they play an irreplaceable role in the ocean food web. Healthy jelly populations sustain beloved endangered species like the Pacific leatherback sea turtle.",
				"creators": [
					{
						"lastName": "montereybayaquarium",
						"creatorType": "author",
						"fieldMode": 1
					}
				],
				"date": "2026-07-09",
				"blogTitle": "Monterey Bay Aquarium",
				"url": "https://montereybayaquarium.tumblr.com/post/821688639483428864/moon-jellies-are-more-than-pretty-faceless",
				"websiteType": "Tumblr",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "glow with the flow"
					},
					{
						"tag": "its not a phase mom"
					},
					{
						"tag": "monterey bay aquarium"
					},
					{
						"tag": "no plastic summer"
					},
					{
						"tag": "plastic free july"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
