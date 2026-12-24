{
	"translatorID": "b8cd30dc-446f-48d1-a123-0f758a0e5b42",
	"label": "Congressional Research Service",
	"creator": "Chin-Yuan Kuo",
	"target": "^https://www\\.congress\\.gov/(crs-product/|search\\?)",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-20 20:34:40"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Chin-Yuan Kuo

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
	if (/\/crs-product\/[A-Z]+\d+/.test(url) && doc.querySelector('.overview table')) {
		return 'report';
	}
	else if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('.result-heading > a[href*="/crs-product/"]');
	for (let row of rows) {
		let href = row.href.replace(/[?#].*/, '');
		let title = ZU.trimInternal(row.textContent);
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
			await scrape(await requestDocument(url));
		}
	}
	else {
		await scrape(doc, url);
	}
}

const PRODUCT_TYPES = {
	Reports: 'CRS Report',
	'In Focus': 'CRS In Focus',
	Insight: 'CRS Insight',
	'Legal Sidebar': 'CRS Legal Sidebar',
	Testimony: 'CRS Testimony',
};

function getField(doc, label) {
	for (let row of doc.querySelectorAll('.overview table tr')) {
		let th = row.querySelector('th');
		if (th && label.test(th.textContent.trim().replace(/:$/, ''))) {
			return ZU.trimInternal(row.querySelector('td').textContent);
		}
	}
	return '';
}

async function scrape(doc, url = doc.location.href) {
	let item = new Zotero.Item('report');
	item.title = ZU.trimInternal(text(doc, 'h1.legDetail') || attr(doc, 'meta[name="dc.title"]', 'content'));
	item.institution = 'Congressional Research Service';
	item.place = 'Washington, DC';

	let type = getField(doc, /^CRS Product Type$/);
	item.reportType = PRODUCT_TYPES[type] || (type ? 'CRS ' + type : 'CRS Report');
	item.reportNumber = getField(doc, /^CRS Product Number$/);

	let date = getField(doc, /^Publication Date$/).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
	if (date) {
		item.date = `${date[3]}-${date[1].padStart(2, '0')}-${date[2].padStart(2, '0')}`;
	}

	for (let author of getField(doc, /^Authors?$/).split(';')) {
		author = author.trim();
		if (author) item.creators.push(ZU.cleanAuthor(author, 'author', author.includes(',')));
	}

	for (let topic of getField(doc, /^Topics?$/).split(';')) {
		topic = topic.trim();
		if (topic) item.tags.push({ tag: topic });
	}

	// Full reports have a summary; In Focus, Insights, etc. don't
	let summary = [...doc.querySelectorAll('.ReportSummary p:not(.SummaryHeading)')]
		.map(p => ZU.trimInternal(p.textContent))
		.filter(Boolean);
	if (summary.length) {
		item.abstractNote = summary.join('\n\n');
	}

	item.url = url.replace(/[?#].*/, '');
	item.language = 'en';
	item.libraryCatalog = 'Congress.gov';

	let pdfURL = doc.querySelector('#textSelector a[href$=".pdf"]')?.href;
	if (pdfURL) {
		item.attachments.push({
			url: pdfURL,
			title: 'Full Text PDF',
			mimeType: 'application/pdf'
		});
	}
	item.attachments.push({
		title: 'Snapshot',
		document: doc
	});

	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.congress.gov/search?q=%7B%22source%22%3A%22crs-products%22%2C%22search%22%3A%22tariffs%22%7D",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.congress.gov/crs-product/R41170",
		"items": [
			{
				"itemType": "report",
				"title": "Multilateral Development Banks: Overview and Issues for Congress",
				"creators": [
					{
						"firstName": "Rebecca M.",
						"lastName": "Nelson",
						"creatorType": "author"
					}
				],
				"date": "2023-09-13",
				"abstractNote": "Multilateral development banks (MDBs) provide financial assistance to developing countries in order to promote economic and social development. The United States is a member and donor to five major MDBs: the World Bank and four regional development banks, including the African Development Bank (AfDB), the Asian Development Bank (AsDB), the European Bank for Reconstruction and Development (EBRD), and the Inter-American Development Bank (IDB).\n\nThe MDBs fund primarily large infrastructure and other development projects and provide budgetary support to governments. The MDBs provide non-concessional financial assistance to governments of middle-income countries, private sector firms in developing countries, and some governments of low-income countries. The MDBs also provide concessional assistance, including grants and loans with low interest rates, to the governments of low-income countries\n\nThe Role of Congress in Shaping U.S. Policy at the MDBs\n\nCongress plays a critical role in U.S. participation in the MDBs through funding and oversight. Congressional legislation is required for the United States to make financial contributions to the banks. Congress also exercises oversight over U.S. participation in the MDBs, managed by the Department of the Treasury, through confirmations of U.S. representatives at the MDBs and hearings. Congress also shapes U.S. policy at the MDBs through legislation. Through legislation, Congress has directed the U.S. Executive Directors to the MDBs to advocate certain policies and how to vote on various issues at the MDBs, issued reporting requirements for the Department of the Treasury on issues related to MDB activities, and tied MDB funding to specific institutional reforms.\n\nSelected Policy Issues\n\nThere are a number of MDB policy issues and questions that Members are actively considering or might consider during the 118th Congress, including the following examples:",
				"institution": "Congressional Research Service",
				"language": "en",
				"libraryCatalog": "Congress.gov",
				"place": "Washington, DC",
				"reportNumber": "R41170",
				"reportType": "CRS Report",
				"shortTitle": "Multilateral Development Banks",
				"url": "https://www.congress.gov/crs-product/R41170",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					},
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Trade & International Finance"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.congress.gov/crs-product/LSB11000",
		"items": [
			{
				"itemType": "report",
				"title": "303 Creative v. Elenis: Supreme Court Recognizes Free Speech Exception to Nondiscrimination Law",
				"creators": [
					{
						"firstName": "Valerie C.",
						"lastName": "Brannon",
						"creatorType": "author"
					}
				],
				"date": "2023-07-06",
				"institution": "Congressional Research Service",
				"language": "en",
				"libraryCatalog": "Congress.gov",
				"place": "Washington, DC",
				"reportNumber": "LSB11000",
				"reportType": "CRS Legal Sidebar",
				"shortTitle": "303 Creative v. Elenis",
				"url": "https://www.congress.gov/crs-product/LSB11000",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					},
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Law, Constitution & Civil Liberties"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.congress.gov/crs-product/RL30588",
		"items": [
			{
				"itemType": "report",
				"title": "Afghanistan: Post-Taliban Governance, Security, and U.S. Policy",
				"creators": [
					{
						"firstName": "Kenneth",
						"lastName": "Katzman",
						"creatorType": "author"
					},
					{
						"firstName": "Clayton",
						"lastName": "Thomas",
						"creatorType": "author"
					}
				],
				"date": "2017-12-13",
				"abstractNote": "The United States, partner countries, and the Afghan government are attempting to reverse recent gains made by the resilient Taliban-led insurgency since the December 2014 transition to a smaller international mission consisting primarily of training and advising the Afghanistan National Defense and Security Forces (ANDSF). The Afghan government has come under increasing domestic criticism not only for failing to prevent insurgent gains but also for its internal divisions that have spurred the establishment of new political opposition coalitions. In September 2014, the United States brokered a compromise to address a dispute over the 2014 presidential election, but a September 2016 deadline was not met for enacting election reforms and deciding whether to elevate the Chief Executive Officer (CEO) position to a prime ministership. The Afghan government has made some measurable progress in reducing corruption and implementing its budgetary and other commitments. It has adopted measures that would enable it to proceed with new parliamentary elections, but no election date has been set.\n\nThe number of U.S. forces in Afghanistan, which peaked at about 100,000 in 2011, is reportedly about 15,000, of which most are assigned to the NATO-led \"Resolute Support Mission\" (RSM) that trains, assists, and advises the ANDSF. About 2,000 of the U.S. contingent are involved in combat against Al Qaeda and other terrorist groups, including the Afghanistan branch of the Islamic State organization (ISIL-Khorasan), under \"Operation Freedom's Sentinel\" (OFS). In August 2017, after several months of deliberation, President Trump announced a new strategy that includes several thousand additional U.S. forces to help Afghan forces break a \"stalemate\" in combat against insurgent groups, as well as expanded authorities to strike Taliban targets. The strategy also appears to signal a U.S. intent to more assertively pressure Pakistan to deny safe haven to Afghan militants.\n\nU.S. officials assert that insurgents control or contest about 40% of Afghan territory, but still are not positioned to overturn the government. In May 2016, the vulnerabilities of the Taliban were exposed when the United States tracked and killed with an unmanned aerial vehicle strike the head of the Taliban, Mullah Akhtar Mohammad Mansour. However, the successor Taliban leadership has continued to produce battlefield gains and rejects new settlement talks with the government. One small insurgent group reached a settlement with the government in late September 2016, but the agreement has not, to date, broadened to other groups. Afghanistan's minorities and women's groups assert concerns that a settlement with the Taliban might erode post-2001 human rights gains. U.S. forces have helped Afghan units kill several successive leaders of the Islamic State affiliate in Afghanistan, but without defeating the group outright.\n\nA component of U.S. policy to help establish a self-sustaining Afghanistan is to encourage economic development and integration into regional trading patterns. However, Afghanistan will remain dependent on foreign aid for many years. Through the end of FY2016, the United States provided about $111 billion to Afghanistan since the fall of the Taliban, of which about 60% has been to equip and train the ANDSF. These figures do not include funds for U.S. military operations in Afghanistan. The FY2017 appropriation for the ANDSF is $4.2 billion; allocations to Afghanistan from economic assistance account appropriations have not yet been finalized. For FY2018, the Trump Administration has requested $4.9 billion for the ANDSF, as well as funding for a number of other priorities, including $650 million in economic support.",
				"institution": "Congressional Research Service",
				"language": "en",
				"libraryCatalog": "Congress.gov",
				"place": "Washington, DC",
				"reportNumber": "RL30588",
				"reportType": "CRS Report",
				"shortTitle": "Afghanistan",
				"url": "https://www.congress.gov/crs-product/RL30588",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					},
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Foreign Affairs"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.congress.gov/crs-product/RL34388",
		"items": [
			{
				"itemType": "report",
				"title": "Child Welfare Issues in the 110th Congress",
				"creators": [
					{
						"firstName": "Emilie",
						"lastName": "Stoltzfus",
						"creatorType": "author"
					}
				],
				"date": "2008-06-17",
				"abstractNote": "As the U.S. Constitution has been interpreted, states have the primary obligation to ensure child welfare. However, Congress provides significant federal funds to help states exercise this responsibility ($7.9 billion appropriated in FY2008). Most of this support is provided for children who are in foster care and who meet specific federal eligibility criteria. This report discusses the federal framework for child welfare policy; reviews the scope of activities, and children and families served, by state child welfare agencies; summarizes several child welfare-related hearings that were held in 2007; describes child welfare and related legislative proposals that have been introduced in the 110th Congress; and reviews child welfare programs for which funding authorization has expired or is set to expire on the last day of FY2008.\n\nChild welfare agencies seek to ensure the well-being of children and their families, including protecting children from abuse or neglect and ensuring that they have a safe and permanent home. In FY2006 child protection agencies found 905,000 children to be victims of abuse or neglect. Some of these children were removed to foster care, some remained in their homes and received services, while others received no further follow-up from the agency. After reaching a recorded high of 567,000 on the last day of FY1999, the number of children in foster care has declined by about 10%, and on the last day of FY2006, an estimated 510,000 children were in foster care. Less than half of these children are eligible for federal foster care support under Title IV-E of the Social Security Act.\n\nLegislation that would respond to a number of the concerns raised in 2007 child welfare hearings has been introduced in the 110th Congress. These proposals would expand the eligible populations served with Title IV-E funds to include (potentially) all children in foster care or adopted (with special needs) from foster care (H.R. 5466, H.R. 4207, S. 2900, S. 1462, H.R. 4091, and S. 3038), as well as children leaving foster care for legal guardianship with a relative (S. 661, H.R. 2188, H.R. 5466, and S. 3038), and youth who choose to remain in foster care until their 21st birthday (S. 1512, H.R. 4208, S. 2560, and H.R. 5466). Other introduced proposals would authorize additional support for child and family services (H.R. 5466 and S. 2237); authorize or require new services or protections for children in, or about to enter, foster care (H.R. 3283, S. 379, S. 382, H.R. 687, and H.R. 5466); seek to improve services for youth who have, or are expected to, age out of care (S. 2341, H.R. 2188, H.R. 4208/S. 2560, and H.R. 3409); help support or permit access to services for kinship caregivers and further encourage their use as caregivers (S. 661, H.R. 2188, H.R. 5645, and H.R. 5466); provide new support for training or other related efforts to improve the child welfare workforce (H.R. 5466, H.R. 2314 and S. 2944); aim to improve foster and adoptive parent recruitment efforts (S. 2395 and H.R. 4198); permit direct access to federal Title IV-E funds for tribal governments (S. 1956, H.R. 4688, and H.R. 5466); and make other related changes intended to enhance the welfare of children, including requiring states to have licensing standards for certain residential programs for youth with emotional or behavioral issues (H.R. 5876), and expanding or making permanent the current Adoption Tax Credit rules (H.R. 273, H.R. 471, S. 561, H.R. 1074, H.R. 3192, and H.R. 4313). This report will be updated as legislative activity occurs.",
				"institution": "Congressional Research Service",
				"language": "en",
				"libraryCatalog": "Congress.gov",
				"place": "Washington, DC",
				"reportNumber": "RL34388",
				"reportType": "CRS Report",
				"url": "https://www.congress.gov/crs-product/RL34388",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					},
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Social Welfare"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
