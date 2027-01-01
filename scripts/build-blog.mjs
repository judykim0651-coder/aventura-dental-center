import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const contentDir = path.join(root, 'content', 'blog');
const blogIndexPath = path.join(root, 'blog.html');
const legacyBlogDir = path.join(root, 'BLOG');
const siteUrl = 'https://aventuradentalcenter.com';

const escapeHtml = (value = '') => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

function parseFrontmatter(text) {
  const match = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!match) return { data: {}, body: text };
  const data = {};
  for (const line of match[1].split('\n')) {
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    data[key] = value;
  }
  return { data, body: text.slice(match[0].length) };
}

function slugFromPost(post) {
  const supplied = post.url?.match(/\/blog\/([^/]+)/)?.[1];
  if (supplied) return supplied;
  return post.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function dateValue(value = '') {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function markdownToHtml(markdown) {
  const lines = markdown
    .replace(/<!--([\s\S]*?)-->/g, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd());
  const html = [];
  let paragraph = [];
  let list = null;
  const inline = (value) => escapeHtml(value)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => `<a href="${escapeHtml(href)}">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/_([^_]+)_/g, '<em>$1</em>');
  const tableRow = (line) => {
    if (!line.trim().startsWith('|') || !line.trim().endsWith('|')) return null;
    return line.trim().slice(1, -1).split('|').map((cell) => cell.trim());
  };
  const isTableDivider = (line) => {
    const cells = tableRow(line);
    return cells?.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
  };
  const renderTable = (header, rows) => {
    const renderRow = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${inline(cell)}</${tag}>`).join('')}</tr>`;
    return `<table>\n<thead>${renderRow(header, 'th')}</thead>\n<tbody>${rows.map((row) => renderRow(row, 'td')).join('\n')}</tbody>\n</table>`;
  };
  const flushParagraph = () => {
    if (paragraph.length) {
      html.push(`<p>${inline(paragraph.join(' '))}</p>`);
      paragraph = [];
    }
  };
  const closeList = () => {
    if (list) {
      html.push(`</${list}>`);
      list = null;
    }
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim()) {
      flushParagraph();
      closeList();
      continue;
    }
    if (line.startsWith('```')) continue;
    const standaloneLink = line.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (standaloneLink) {
      flushParagraph();
      closeList();
      const [, label, href] = standaloneLink;
      const ctaType = /^tel:/i.test(href) ? 'primary' : 'secondary';
      html.push(`<p data-mega-cta="${ctaType}"><strong><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></strong></p>`);
      continue;
    }
    const heading = line.match(/^(#{2,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = Math.min(4, heading[1].length);
      const text = heading[2].replace(/[`*_]/g, '');
      const id = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      html.push(`<h${level} id="${escapeHtml(id)}">${inline(text)}</h${level}>`);
      continue;
    }
    const header = tableRow(line);
    if (header && isTableDivider(lines[index + 1] || '')) {
      flushParagraph();
      closeList();
      const rows = [];
      index += 2;
      while (index < lines.length) {
        const row = tableRow(lines[index]);
        if (!row) {
          index -= 1;
          break;
        }
        rows.push(row);
        index += 1;
      }
      html.push(renderTable(header, rows));
      continue;
    }
    const item = line.match(/^[-*]\s+(.+)$/);
    if (item) {
      flushParagraph();
      if (!list) {
        list = 'ul';
        html.push('<ul>');
      }
      html.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    closeList();
    paragraph.push(line);
  }
  flushParagraph();
  closeList();
  return html.join('\n');
}

function readPosts() {
  return fs.readdirSync(contentDir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => {
      const file = path.join(contentDir, name);
      const raw = fs.readFileSync(file, 'utf8');
      const { data, body } = parseFrontmatter(raw);
      if (!data.title) throw new Error(`${file} is missing frontmatter title`);
      return { ...data, body, source: name, slug: slugFromPost(data) };
    })
    .sort((a, b) => dateValue(b.date) - dateValue(a.date));
}

function currentCards() {
  const index = fs.readFileSync(blogIndexPath, 'utf8');
  const cards = new Map();
  const cardPattern = /<a href="\/blog\/([^"]+)" class="post-card">[\s\S]*?<\/a>/g;
  for (const match of index.matchAll(cardPattern)) {
    const title = match[0].match(/<h3>([\s\S]*?)<\/h3>/)?.[1]?.trim();
    if (title) cards.set(title, match[0]);
  }
  return { index, cards };
}

function legacyCard(cards, title) {
  const card = cards.get(title);
  if (!card) return null;
  return card.startsWith('          ') ? card : `          ${card}`;
}

// featuredImage is either a file in img/ or an absolute https URL (MEGA-published
// posts host their hero on S3). Returns the src relative to the page's folder.
function heroSrc(post, prefix) {
  const value = String(post.featuredImage || '').trim();
  if (/^https:\/\//i.test(value)) return value;
  const file = value && fs.existsSync(path.join(root, 'img', value)) ? value : 'blog-hero.jpg';
  return `${prefix}${file}`;
}

// Keep intrinsic dimensions on blog cards so the grid reserves image space
// before local or MEGA-hosted featured images finish loading.
const imageDimensions = new Map([
  ['tooth-sensitivity-causes-when-to-see-a-dentist.webp', [1344, 768]],
  ['cracked-tooth-symptoms.webp', [1600, 800]],
  ['dry-socket-prevention-after-tooth-extraction-what-patients-should-know-923990.webp', [1600, 800]],
  ['cracked-tooth-vs-cavity-what-patients-should-know-745661.webp', [1600, 800]],
  ['root-canal-vs-dental-implant-what-to-know-527677.webp', [1344, 768]],
  ['senior-dental-care-in-aventura-fl-what-to-expect-928466.webp', [1344, 768]],
  ['how-much-does-a-tooth-extraction-cost-what-affects-the-price-955595.webp', [1600, 800]],
  ['professional-teeth-whitening-vs-at-home-whitening-cost-results-and-safety-501339.webp', [1344, 768]],
]);

function addImageDimensions(card) {
  return card.replace(/<img\b([^>]*?)>/, (tag, attributes) => {
    if (/\bwidth="\d+"/.test(attributes) && /\bheight="\d+"/.test(attributes)) return tag;
    const src = attributes.match(/\bsrc="([^"]+)"/)?.[1];
    const filename = src ? decodeURIComponent(src.split('/').pop().split('?')[0]) : '';
    const dimensions = imageDimensions.get(filename);
    if (!dimensions) return tag;
    return `<img${attributes} width="${dimensions[0]}" height="${dimensions[1]}">`;
  });
}

function newCard(post) {
  const image = heroSrc(post, 'img/');
  const excerpt = post.description || post.excerpt || `${post.title}. Read this guide from Aventura Dental Center.`;
  const date = post.date || '';
  const tag = post.tag || 'DentalTreatment';
  return `          <a href="/blog/${escapeHtml(post.slug)}" class="post-card">\n            <span class="post-card__badge">${escapeHtml(tag)}</span>\n            <img src="${escapeHtml(image)}" alt="${escapeHtml(post.imageAlt || post.title)}" loading="lazy">\n            <div class="post-card__gradient" aria-hidden="true"></div>\n            <div class="post-card__content">\n              <h3>${escapeHtml(post.title)}</h3>\n              <p class="post-card__excerpt">${escapeHtml(excerpt)}</p>\n              <div class="post-card__meta">\n                <span class="post-card__author">${escapeHtml(post.author || 'Aventura Dental Center')}</span>\n                <span class="post-card__date">${escapeHtml(date)}${post.readTime ? ` · ${escapeHtml(post.readTime)} read` : ''}</span>\n              </div>\n              <div class="post-card__cta-row"><div class="post-card__arrow" aria-hidden="true">→</div></div>\n            </div>\n          </a>`;
}

function updateIndex(posts, current = currentCards()) {
  const { index, cards } = current;
  const cardHtml = posts.map((post) => addImageDimensions(legacyCard(cards, post.title) || newCard(post))).join('\n');
  const start = index.indexOf('<div class="blog-grid scroll-animate">');
  const end = index.indexOf('\n        </div>\n      </div>\n    </section>', start);
  if (start < 0 || end < 0) throw new Error('Could not locate the blog card grid in blog.html');
  let updated = index.slice(0, start)
    + '<div class="blog-grid scroll-animate">\n          <!-- BLOG_CARDS_START -->\n'
    + cardHtml + '\n          <!-- BLOG_CARDS_END -->'
    + index.slice(end);
  updated = updated.replace(/(<p class="blog-page-header__count scroll-animate">)\d+ posts found(<\/p>)/, `$1${posts.length} posts found$2`);
  fs.writeFileSync(blogIndexPath, updated);
}

function plainMarkdown(value = '') {
  return String(value)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function faqEntries(markdown, headingPattern = /^##\s+frequently asked questions\s*$/i,
  questionPattern = /^###\s+(.+)$/) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => headingPattern.test(line.trim()));
  if (start < 0) return [];
  const entries = [];
  let current = null;
  for (const line of lines.slice(start + 1)) {
    const heading = line.match(questionPattern);
    if (heading) {
      if (current?.answer.length) entries.push(current);
      current = { question: plainMarkdown(heading[1]), answer: [] };
      continue;
    }
    if (/^##\s+/.test(line) && current) break;
    if (current && line.trim()) current.answer.push(plainMarkdown(line));
  }
  if (current?.answer.length) entries.push(current);
  return entries;
}

function schemaImage(post) {
  const value = String(post.featuredImage || '').trim();
  if (/^https:\/\//i.test(value)) return value;
  return `${siteUrl}/img/${value || 'blog-hero.jpg'}`;
}

function invisalignCostFaqSchema() {
  return `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    name: 'Frequently asked questions about Invisalign cost',
    url: `${siteUrl}/blog/invisalign-cost`,
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Can I know my Invisalign cost from a photo?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'A photo may help start a conversation, but it cannot replace an examination and the records needed for treatment planning. A personal estimate depends on your alignment goals, oral health, projected plan, follow-up, and retention details.',
        },
      },
      {
        '@type': 'Question',
        name: 'Does a longer treatment plan always cost more?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Not necessarily in a way that can be predicted without reviewing the proposed plan. Treatment length, number of stages, complexity, follow-up, refinements, and included services can all matter. Ask the practice to explain how the estimate is built rather than assuming a simple month-by-month formula.',
        },
      },
      {
        '@type': 'Question',
        name: 'Will dental insurance pay for Invisalign?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'That depends on your policy. Some plans may provide an orthodontic benefit with limits or exclusions, and some may not cover clear aligners. Confirm the details with your insurer and ask whether a pre-treatment estimate is available before relying on a coverage assumption.',
        },
      },
      {
        '@type': 'Question',
        name: 'Are retainers included in the estimate?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Inclusion varies by practice and treatment arrangement. Ask whether the proposed estimate includes the first retainers, follow-up instructions, and any replacement policy. Your clinician can explain what retention approach is appropriate for your plan.',
        },
      },
      {
        '@type': 'Question',
        name: 'What should I do next if I am comparing prices?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Compare the scope of each plan, not only its headline price. Ask what records, aligners, visits, refinements, retainers, and payment terms are included. An evaluation at Aventura Dental Center can help determine whether clear aligners fit your goals and provide an individualized estimate.',
        },
      },
    ],
  })}</script>`;
}

function toothExtractionCostFaqSchema() {
  return `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Why do extraction estimates differ?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Tooth removal is not one identical procedure for everyone. A tooth that is visible and accessible may be approached differently from a tooth that is broken near the gumline or has not fully emerged. The dentist considers examination findings, any needed imaging, the tooth’s position and condition, and your medical and dental history. Those details help determine whether extraction is appropriate and what approach may be considered. A price range found online cannot account for your individual findings, and the same description of a procedure may not mean the same plan in every case. Ask the dentist to explain what was observed and how it affects the recommended care before comparing totals.',
        },
      },
      {
        '@type': 'Question',
        name: 'What parts of the plan may affect the estimate?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'An evaluation may include a discussion of symptoms and history, an examination and imaging when needed. Ask whether the estimate includes those items or lists them separately. If imaging is recommended, you can ask what question it helps answer and whether existing records can be considered. Do not assume every visit needs the same imaging. The dentist may consider whether the tooth is fully erupted, damaged, difficult to access or otherwise requires a more involved approach. Complexity is determined by clinical findings, not by a label alone. Ask what makes the proposed approach suitable for your tooth, whether any alternatives are relevant, and what parts of the work the estimate covers. Ask what anesthesia or other comfort measures are proposed and whether they are included in the estimate. The appropriate plan depends on the procedure and your health information. Do not assume a particular sedation option is available, necessary or included without confirming it with the office. If you feel anxious, mention that before treatment so the team can discuss the plan and your questions. Clarify what follow-up is advised and whether it is included. Ask whom to contact if you have concerns afterward, what instructions you should follow and whether a separate visit could be billed separately. Understanding the aftercare plan helps you compare the full proposed care rather than focusing only on the removal itself.',
        },
      },
      {
        '@type': 'Question',
        name: 'Should you plan to replace the tooth?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Removing a tooth and replacing it are separate decisions. Depending on the circumstances, a dentist may discuss options such as an implant, bridge or denture. Not every option suits every patient, and timing and sequence can vary. Replacement planning can involve additional evaluation or treatment beyond the extraction estimate. Aventura Dental Center describes restorative and replacement services on its dental services page; an individual discussion is needed to understand what may fit your situation. If replacement may matter to you, raise it before extraction when practical. Ask whether replacement is recommended, what choices may be considered, when they might be discussed and which items belong to each estimate. The questions do not commit you to a particular option. They help you understand the decisions and possible sequence.',
        },
      },
      {
        '@type': 'Question',
        name: 'What should you ask about dental insurance?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Coverage depends on your individual plan and its terms. Before treatment, request an itemized estimate and check directly with your insurer about: Whether the proposed extraction is covered under your specific benefits. Any deductible, annual maximum, waiting period or limitations that may apply. Whether evaluation, imaging, anesthesia or follow-up may be billed separately. Whether replacement treatment is assessed as a separate benefit. What your estimated share may be, and whether that amount could change after claim processing. A benefits estimate is not necessarily a guarantee of payment. Ask the office what information it can provide to help you check your benefits. Aventura Dental Center’s patient FAQ describes insurance assistance and payment methods; contact the practice to clarify what applies to you.',
        },
      },
      {
        '@type': 'Question',
        name: 'How can you compare estimates?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Compare what each plan includes, not only the total at the bottom. If you seek another opinion, provide relevant records when possible and ask whether both estimates cover the same procedure and related items. A lower initial figure may exclude evaluation, imaging or follow-up, so clarify before drawing a comparison. 1. Ask what finding or diagnosis led to the recommendation. 2. Confirm the planned extraction approach and anesthesia. 3. Request an itemized estimate and identify exclusions. 4. Ask whether follow-up or aftercare is included and what could require another visit. 5. Discuss whether tooth replacement is relevant and request a separate estimate if needed. 6. Check anticipated coverage and your possible share with your insurer. For example, two estimates may appear different because one includes imaging and follow-up while the other lists only the procedure. Ask the offices to identify each included item, any separately billed service and the assumptions behind the recommended approach. Then compare like with like. If an item is unclear, get an explanation before deciding; this is more useful than treating a broad online range as a quote.',
        },
      },
    ],
  })}</script>`;
}

function postSchema(post, canonical, description) {
  const image = schemaImage(post);
  const graph = [
    {
      '@type': 'BlogPosting',
      headline: post.title,
      description,
      image,
      datePublished: post.date || undefined,
      dateModified: post.modified || post.date || undefined,
      author: { '@type': 'Organization', name: 'Aventura Dental Center' },
      publisher: {
        '@type': 'Organization',
        name: 'Aventura Dental Center',
        logo: { '@type': 'ImageObject', url: `${siteUrl}/img/aventura-dental-center.webp` },
      },
      mainEntityOfPage: canonical,
      url: canonical,
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${siteUrl}/blog` },
        { '@type': 'ListItem', position: 3, name: post.title, item: canonical },
      ],
    },
  ];
  const questions = post.slug === 'invisalign-cost' ? [] : faqEntries(post.body,
    post.slug === 'what-is-gum-disease'
      ? /^##\s+frequently asked questions about gum disease\s*$/i
      : /^##\s+frequently asked questions\s*$/i,
    post.slug === 'professional-teeth-whitening-vs-at-home-whitening'
      ? /^\*\*(.+)\*\*\\?$/
      : /^###\s+(.+)$/);
  if (questions.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: questions.map(({ question, answer }) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer.join(' ') },
      })),
    });
  }
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>`;
}

function wisdomTeethRemovalHowToSchema() {
  return `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    '@id': 'https://aventuradentalcenter.com/blog/how-long-does-wisdom-teeth-removal-take#howto',
    name: 'How Long Does Wisdom Teeth Removal Take?',
    description: 'How long does wisdom teeth removal take? There is no single appointment length that fits every patient.',
    step: [
      {
        '@type': 'HowToStep',
        name: 'History and conversation',
        text: 'The dental professional asks about your concern, relevant health history, and what you hope to understand or address.',
      },
      {
        '@type': 'HowToStep',
        name: 'Examination',
        text: 'The clinician looks at the area and considers how the tooth relates to nearby teeth and tissues.',
      },
      {
        '@type': 'HowToStep',
        name: 'Imaging review',
        text: 'Existing images may be considered, or imaging may be recommended if it would help assess the tooth. X-rays depend on need; they are not automatically part of every dental visit.',
      },
      {
        '@type': 'HowToStep',
        name: 'Planning and preparation',
        text: 'The planned approach is explained, and the team prepares for the procedure if removal is scheduled and appropriate.',
      },
      {
        '@type': 'HowToStep',
        name: 'Removal',
        text: 'The time varies with access, tooth position, and the steps needed to remove it.',
      },
      {
        '@type': 'HowToStep',
        name: 'Instructions and questions',
        text: 'Before leaving, you should have an opportunity to review the care instructions relevant to your treatment plan.',
      },
    ],
  })}</script>`;
}

function wisdomTeethRemovalRecoveryHowToSchema() {
  return `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    '@id': 'https://aventuradentalcenter.com/blog/wisdom-teeth-removal-recovery#howto',
    name: 'Wisdom Teeth Removal Recovery: General Aftercare Steps',
    description: 'General steps for protecting the extraction site, following aftercare instructions, monitoring warning signs, and deciding when to contact a dental professional after wisdom teeth removal. Follow the instructions from your own dentist or oral surgeon.',
    step: [
      {
        '@type': 'HowToStep',
        name: 'Protect the clot and extraction site',
        text: 'Use gauze only as directed by your dental professional. Do not probe the socket. Avoid forceful rinsing or spitting for the period specified in your aftercare directions. Ask your clinician when to resume brushing near the extraction site and before using a straw, smoking, vaping, or returning to habits that create suction.',
      },
      {
        '@type': 'HowToStep',
        name: 'Choose food and fluids according to your instructions',
        text: 'Choose foods that are easy to manage without chewing hard near the extraction area. Soft options may include yogurt, scrambled eggs, cooled oatmeal, or smooth soup that is not hot. Take small bites, chew away from the area if comfortable and consistent with your instructions, avoid very hard, crunchy, sticky, or lodging foods until your clinician says they are appropriate, and drink fluids as allowed by your care instructions.',
      },
      {
        '@type': 'HowToStep',
        name: 'Follow care instructions and manage comfort',
        text: 'Use medication, gauze, or a rinse only as instructed. Do not add a medicine, rinse, or home remedy without checking. Follow directions about medication, cold packs or other comfort measures, rest, and returning to work, school, exercise, or other activities. Ask a clinician or pharmacist what to do if a dose is missed or pain is not controlled as expected.',
      },
      {
        '@type': 'HowToStep',
        name: 'Watch for changes and contact a dental office',
        text: 'Contact the dental office that performed the procedure if you are worried, symptoms worsen, or you have questions about bleeding, pain, swelling, medication, or the site. Call promptly for bleeding that does not settle as instructed, increasing or severe pain, worsening swelling, fever, or a bad taste or discharge. If you have trouble breathing or swallowing, or another severe or rapidly worsening problem, seek emergency medical care.',
      },
      {
        '@type': 'HowToStep',
        name: 'Keep instructions organized and prepare questions',
        text: 'Keep written instructions nearby and make a simple checklist of only the actions your clinician asked you to take. Note when a concern began and whether it is improving, unchanged, or worsening if safe and practical. Before calling, be ready to describe the treated tooth or side, procedure date, symptoms, medicines taken, and follow-up plan. Ask the dental team to clarify conflicting or unclear instructions.',
      },
    ],
  })}</script>`;
}

function cosmeticDentistryCostHowToSchema() {
  return `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: 'How Much Does Cosmetic Dentistry Cost?',
    step: [
      {
        '@type': 'HowToStep',
        name: 'Start with the concern, not a procedure name.',
        text: 'Start with the concern, not a procedure name. A stain, a small chip, a worn edge, a gap, and crowded teeth are not the same request. The dentist matches the request to a service only after looking at the tooth.',
      },
      {
        '@type': 'HowToStep',
        name: 'Bring a photo of the change you have in mind, and point to the teeth you actually want addressed.',
        text: 'Bring a photo of the change you have in mind, and point to the teeth you actually want addressed. That keeps the estimate tied to a real set of teeth instead of a full-smile assumption.',
      },
      {
        '@type': 'HowToStep',
        name: 'Dr. Bistritz then walks through options that fit the findings, your comfort, and a realistic timeline.',
        text: 'At a cosmetic visit, the team asks what you want to change, reviews health history, and examines teeth and gums. Imaging is taken when it is needed, not as a promise at every appointment. Dr. Bistritz then walks through options that fit the findings, your comfort, and a realistic timeline.',
      },
      {
        '@type': 'HowToStep',
        name: 'Ask for the teeth involved, the material, the visits, any prep or restorative steps, and what maintenance is expected afterward.',
        text: 'A useful quote is a written list, not a single round number. Ask for the teeth involved, the material, the visits, any prep or restorative steps, and what maintenance is expected afterward. Also ask what is not included, such as a nightguard if you clench, or a replacement if a veneer chips years later.',
      },
    ],
  })}</script>`;
}

function renderNewPages(posts, cards) {
  const templatePath = path.join(legacyBlogDir, 'dental-implants-guide.html');
  const template = fs.readFileSync(templatePath, 'utf8');
  const mainStart = template.indexOf('<main');
  const mainEnd = template.indexOf('</main>') + '</main>'.length;
  const head = template.slice(0, mainStart);
  const tail = template.slice(mainEnd);
  for (const post of posts) {
    const output = path.join(legacyBlogDir, `${post.slug}.html`);
    // The original site keeps hand-built HTML for these legacy posts. Only
    // render a file when a new markdown post has no existing card/page yet.
    if (fs.existsSync(output) || cards.has(post.title)) continue;
    const image = heroSrc(post, '../img/');
    const canonical = `${siteUrl}/blog/${post.slug}`;
    const description = post.description || post.excerpt || post.title;
    // Search-result metadata can be scoped to the <title> and description
    // tags without changing the social cards or structured-data summary.
    // Keep the older metaTitle behavior for posts that do not opt into the
    // search-only fields.
    const searchOnlyMetadata = post.searchTitle || post.searchDescription;
    const socialTitle = searchOnlyMetadata
      ? `${post.title} | Aventura Dental Center`
      : (post.metaTitle || `${post.title} | Aventura Dental Center`);
    const searchTitle = post.searchTitle || socialTitle;
    const searchDescription = post.searchDescription || description;
    const pageHead = head
      .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(searchTitle)}</title>`)
      .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${escapeHtml(searchDescription)}">`)
      .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${canonical}">`)
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${escapeHtml(socialTitle)}">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${escapeHtml(description)}">`)
      .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${canonical}">`)
      .replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${escapeHtml(schemaImage(post))}">`)
      .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${escapeHtml(socialTitle)}">`)
      .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${escapeHtml(description)}">`)
      .replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${escapeHtml(schemaImage(post))}">`)
      .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, postSchema(post, canonical, description));
    const scopedHead = post.slug === 'how-much-does-cosmetic-dentistry-cost'
      ? pageHead.replace('</head>', `${cosmeticDentistryCostHowToSchema()}\n</head>`)
      : post.slug === 'wisdom-teeth-removal-recovery'
      ? pageHead.replace('</head>', `${wisdomTeethRemovalRecoveryHowToSchema()}\n</head>`)
      : post.slug === 'how-long-does-wisdom-teeth-removal-take'
        ? pageHead.replace('</head>', `${wisdomTeethRemovalHowToSchema()}\n</head>`)
      : post.slug === 'invisalign-cost'
        ? pageHead.replace('</head>', `${invisalignCostFaqSchema()}\n</head>`)
        : post.slug === 'how-much-does-a-tooth-extraction-cost'
          ? pageHead.replace('</head>', `${toothExtractionCostFaqSchema()}\n</head>`)
        : pageHead;
    const body = `<main id="main" tabindex="-1">\n    <section class="section section--blog-post blog-post-page-top" aria-labelledby="blog-post-heading">\n      <div class="container">\n        <div class="blog-post-layout scroll-animate">\n          <article class="blog-post-main">\n            <nav class="breadcrumb breadcrumb--light" aria-label="Breadcrumb"><a href="/">Home</a> &gt; <a href="/blog">Blog</a> &gt; ${escapeHtml(post.title)}</nav>\n            <h1 class="blog-post-title" id="blog-post-heading">${escapeHtml(post.title)}</h1>\n            <div class="blog-post-meta-row"><p>Published ${escapeHtml(post.date || '')} by <a href="/blog">${escapeHtml(post.author || 'Aventura Dental Center')}</a></p><a href="/blog" class="blog-post-category">${escapeHtml(post.tag || 'DentalTreatment')}</a></div>\n            <div class="blog-post-featured"><img src="${escapeHtml(image)}" alt="${escapeHtml(post.imageAlt || post.title)}" fetchpriority="high"></div>\n            <div class="blog-post-prose">${markdownToHtml(post.body)}</div>\n          </article>\n        </div>\n      </div>\n    </section>\n  </main>`;
    fs.writeFileSync(output, `${scopedHead}${body}${tail}`);
  }
}

// Every post page the site serves (BLOG/<slug>.html, rewritten from
// /blog/<slug>) must be in sitemap.xml. Only adds missing entries; skips
// slugs that vercel.json redirects elsewhere.
function updateSitemap(posts) {
  const sitemapPath = path.join(root, 'sitemap.xml');
  if (!fs.existsSync(sitemapPath)) return 0;
  let sitemap = fs.readFileSync(sitemapPath, 'utf8');
  const redirected = new Set(
    (JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).redirects || [])
      .map((redirect) => redirect.source)
  );
  const dates = new Map();
  for (const post of posts) {
    const parsed = dateValue(post.date);
    if (!parsed) continue;
    const day = new Date(parsed).toISOString().slice(0, 10);
    dates.set(post.slug, day);
    dates.set(post.source.replace(/\.md$/, ''), day);
  }
  const added = [];
  for (const name of fs.readdirSync(legacyBlogDir).sort()) {
    if (!name.endsWith('.html')) continue;
    const slug = name.slice(0, -'.html'.length);
    const loc = `${siteUrl}/blog/${slug}`;
    if (redirected.has(`/blog/${slug}`) || sitemap.includes(`<loc>${loc}</loc>`)) continue;
    const lastmod = dates.get(slug);
    added.push(`  <url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`);
  }
  if (!added.length) return 0;
  const end = sitemap.lastIndexOf('</urlset>');
  if (end < 0) throw new Error('Could not locate </urlset> in sitemap.xml');
  sitemap = `${sitemap.slice(0, end)}${added.join('\n')}\n${sitemap.slice(end)}`;
  fs.writeFileSync(sitemapPath, sitemap);
  return added.length;
}

const posts = readPosts();
const current = currentCards();
updateIndex(posts, current);
renderNewPages(posts, current.cards);
const sitemapAdded = updateSitemap(posts);
console.log(`Built blog index from ${posts.length} markdown posts; added ${sitemapAdded} sitemap entries.`);
