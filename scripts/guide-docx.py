"""Builds a guide as a PDF, and as the Word document it is made from, with the same text and pictures as its page under
/docs (src/guides/<guide>.md).

    python scripts/guide-docx.py national-representatives IOL2027-national-representative-guide.docx --pdf

Needs Node 24, python-docx and Pillow. With Word on Windows (and pywin32) it also works out the page numbers of the
contents, fixes where each page starts (so that Google Docs shows the same pages) and makes a picture a little smaller
where that fills a page which would stay half empty; --pdf then saves the finished PDF beside the document, the file to hand
out. Without Word there is no PDF, and the page numbers are worked out when someone opens the document in Word.
"""
import argparse
import datetime
import io
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://iol2027.ioling.org'
FONT = 'Calibri'
PLUM, NIGHT, INK, GREY, RED, LINE = '681F7A', '1D0929', '2E2833', '5D565F', 'B5473C', 'D9D2DC'
WIDTH = 16.6          # the column of text, in cm
PER_PIXEL = .0085     # cm on paper for each pixel of a picture: the portal looks equally large in all of them
TALLEST = 20.5        # cm; with its notes, such a picture still fits on one page
SMALLEST = .0061      # cm for each pixel, when a picture has to shrink to fit on the page of its steps
SPARE = .7            # cm left free on every page: Google Docs sets the same page up to .4 cm longer than Word

# The guide is read with the website's own reader, so the two can never understand the text differently.
READ = """
import { readFileSync } from 'node:fs'
import { parseGuide } from './src/guides/parse.ts'
import { feeTable } from './src/siteData.ts'
console.log(JSON.stringify({ guide: parseGuide(readFileSync(process.argv[1], 'utf8')), fees: feeTable }))
"""


def element(tag, **attributes):
    made = OxmlElement(tag)
    for name, value in attributes.items():
        made.set(qn('w:' + name), str(value))
    return made


def together(text):
    """A number stays on the line of the word it belongs to: USD 400, IOL 2027, 21 July, 10 MB (as on the website)."""
    text = re.sub(r'\b(USD|IOL) (?=\d)', '\\1\u00a0', text)
    return re.sub(r'(\d) (?=(?:January|March|April|May|June|July|MB)\b)', '\\1\u00a0', text)


def sign():
    """The small red sign beside something to be careful about, as on the website."""
    picture = Image.new('RGBA', (240, 240))
    draw = ImageDraw.Draw(picture)
    colour = f'#{RED}'
    draw.ellipse((20, 20, 220, 220), outline=colour, width=20)
    draw.line((120, 72, 120, 126), fill=colour, width=20)
    draw.ellipse((108, 152, 132, 176), fill=colour)
    return as_file(picture)


def as_file(picture, **options):
    file = io.BytesIO()
    picture.save(file, 'PNG', optimize=True, **options)
    file.seek(0)
    return file


def name_of(identifier):
    """Word's bookmarks have no hyphens in their names."""
    return 'guide_' + identifier.replace('-', '_')


class Guide:
    def __init__(self, name, guide, prices, scales, pages, starts):
        self.name, self.guide, self.prices, self.scales, self.pages = name, guide, prices, scales, pages
        self.starts = starts  # the numbers of the paragraphs that start a page; None in a draft, where Word still has to find them
        self.doc = Document()
        self.count = self.marks = 0
        self.lists = 100
        self.group = None  # the first of the paragraphs that Word keeps on one page with what comes next
        self.after_table = False
        self.look()
        self.first_page()
        for number, section in enumerate(guide['sections']):
            heading = self.paragraph(section['title'], 'Heading 1', stays=True)
            if number == 0:
                heading.paragraph_format.page_break_before, heading.paragraph_format.space_before = True, Pt(0)
            self.bookmark(name_of(section['id']), heading, heading)
            blocks = section['blocks']
            for place, block in enumerate(blocks):
                # What leads to a picture or a table is on the same page with it; so is a line that ends with a colon and its list.
                ahead = [each['kind'] for each in blocks[place + 1:]]
                until = next((kind for kind in ahead if kind not in ('text', 'bullets', 'steps')), '')
                block['stays'] = until in ('picture', 'table', 'fees') or block.get('text', '').endswith(':')
                getattr(self, block['kind'])(block)

    # How everything looks: in the document's styles, so that it can be changed in one place in Word too.
    def look(self):
        page = self.doc.sections[0]
        page.page_width, page.page_height = Cm(21), Cm(29.7)
        page.left_margin = page.right_margin = Cm((21 - WIDTH) / 2)
        page.top_margin, page.bottom_margin, page.footer_distance = Cm(1.9), Cm(2 + SPARE if self.starts is None else 2), Cm(1)
        page.different_first_page_header_footer = True

        styles = self.doc.styles
        styles.element.find('.//' + qn('w:lang')).set(qn('w:val'), 'en-GB')

        def style(name, size, before=0, after=0, line=1.15, colour=INK, bold=False, kind=WD_STYLE_TYPE.PARAGRAPH, known=False):
            made = styles[name] if name in [each.name for each in styles] else styles.add_style(name, kind, known)
            made.font.name, made.font.size, made.font.bold = FONT, Pt(size), bold
            made.font.color.rgb = RGBColor.from_string(colour)
            fonts = made.element.rPr.rFonts
            for old in list(fonts.attrib):
                del fonts.attrib[old]
            for script in ('ascii', 'hAnsi', 'cs', 'eastAsia'):
                fonts.set(qn('w:' + script), FONT)
            if kind == WD_STYLE_TYPE.PARAGRAPH:
                space = made.paragraph_format
                space.space_before, space.space_after, space.line_spacing = Pt(before), Pt(after), line
                space.widow_control = space.keep_together = True
            return made

        style('Normal', 11, after=6)
        style('Title', 30, before=14, after=8, line=1, colour=PLUM, bold=True)
        style('Subtitle', 13, after=14, line=1.2).font.italic = False
        style('Heading 1', 19, before=24, after=7, line=1.05, colour=PLUM, bold=True)
        style('Heading 2', 13, before=14, after=4, line=1.1, colour=NIGHT, bold=True)
        style('List Number', 11, after=4)
        style('List Bullet', 11, after=4)
        style('Guide contents', 14, before=18, after=6, colour=NIGHT, bold=True)
        style('toc 1', 11.5, after=3.5, known=True)
        style('Guide small', 10, after=6, colour=GREY)
        style('Guide picture', 11, before=6, after=5, line=1)
        style('Guide picture note', 10, after=2.5, line=Pt(13))  # the same for every line, whatever the height of its number
        style('Guide careful', 11, before=10, after=14, colour=NIGHT)
        style('Guide table', 10, line=1.1)
        style('Footer', 9, colour=GREY)
        link = style('Hyperlink', 11, colour=PLUM, kind=WD_STYLE_TYPE.CHARACTER, known=True)
        link.font.size, link.font.underline, link.font.bold = None, True, None

        # What the styles of python-docx have and these should not: a line, wide letters, other tabs, no room between items.
        for name, part in (('Title', 'w:pPr/w:pBdr'), ('Title', 'w:rPr/w:spacing'), ('Subtitle', 'w:rPr/w:spacing'), ('Footer', 'w:pPr/w:tabs'),
                           ('List Number', 'w:pPr/w:contextualSpacing'), ('List Bullet', 'w:pPr/w:contextualSpacing')):
            for old in styles[name].element.xpath(part):
                old.getparent().remove(old)
        for name, left in (('Guide picture note', .6), ('Guide careful', .7)):
            shape = styles[name].paragraph_format
            shape.left_indent, shape.first_line_indent = Cm(left), Cm(-left)
            shape.tab_stops.add_tab_stop(Cm(left))
        styles['toc 1'].paragraph_format.tab_stops.add_tab_stop(Cm(WIDTH), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
        lines = element('w:pBdr')
        for side in ('top', 'bottom'):
            lines.append(element('w:' + side, val='single', sz=6, space=6, color=LINE))
        styles['Guide careful'].element.pPr.insert_element_before(lines, 'w:shd', 'w:tabs', 'w:spacing', 'w:ind', 'w:jc')

        # Bullets and steps of our own; each list of steps is counted from its own first number.
        numbering = self.doc.part.numbering_part.element
        first = numbering.find(qn('w:num'))
        for identifier, kind, text in ((90, 'decimal', '%1.'), (91, 'bullet', '•')):
            first.addprevious(parse_xml(
                f'<w:abstractNum {nsdecls("w")} w:abstractNumId="{identifier}"><w:multiLevelType w:val="singleLevel"/>'
                f'<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="{kind}"/><w:lvlText w:val="{text}"/><w:lvlJc w:val="left"/>'
                f'<w:pPr><w:ind w:left="397" w:hanging="397"/></w:pPr><w:rPr><w:rFonts w:ascii="{FONT}" w:hAnsi="{FONT}" w:cs="{FONT}"/>'
                f'<w:b/><w:color w:val="{PLUM}"/></w:rPr></w:lvl></w:abstractNum>'))

        about = self.doc.core_properties
        about.title, about.subject = self.guide['title'], 'IOL 2027, Bangkok'
        about.author = about.last_modified_by = 'IOL 2027 Organising Committee'
        about.comments, about.language = '', 'en-GB'
        about.created = about.modified = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None, microsecond=0)

        footer = page.footer.paragraphs[0]
        footer.paragraph_format.tab_stops.add_tab_stop(Cm(WIDTH), WD_TAB_ALIGNMENT.RIGHT)
        footer.add_run(f'IOL\u00a02027 · {self.guide["title"]}\t')
        self.field(footer, 'PAGE', '2')

    def first_page(self):
        mark = Image.open(ROOT / 'public/assets/iol-mark.png').convert('RGBA')
        mark = mark.crop(mark.getbbox())
        mark.thumbnail((900, 900), Image.Resampling.LANCZOS)
        shown = self.doc.add_paragraph().add_run().add_picture(as_file(mark), height=Cm(3.9))
        shown._inline.docPr.set('descr', 'IOL 2027')
        self.paragraph(self.guide['title'], 'Title')
        self.paragraph(self.guide['intro'], 'Subtitle')
        self.paragraph('Contents', 'Guide contents', stays=True)
        sections = self.guide['sections']
        for number, section in enumerate(sections):
            line = self.doc.add_paragraph(style='toc 1')
            if number == 0:
                self.field_part(line, 'begin')
                self.field_part(line, code='TOC \\o "1-1" \\h \\z \\u')
                self.field_part(line, 'separate')
            before = len(line._p)
            line.add_run(together(section['title']) + '\t')
            self.field(line, f'PAGEREF {name_of(section["id"])} \\h', str(self.pages.get(name_of(section['id']), '')))
            jump = element('w:hyperlink', anchor=name_of(section['id']), history=1)
            for run in list(line._p)[before:]:
                jump.append(run)
            line._p.append(jump)
            if number == len(sections) - 1:
                self.field_part(line, 'end')
        today = datetime.date.today()
        address = f'{SITE}/docs/{self.name}'
        about = self.paragraph(f'This copy is from {today.day} {today:%B %Y}. The newest version is at [{address[8:]}]({address}).', 'Guide small')
        about.paragraph_format.space_before = Pt(16)
        if not self.pages:
            self.doc.settings.element.append(element('w:updateFields', val='true'))

    def line(self, style=None):
        """An empty paragraph. In a draft it has a name, so that Word can tell which ones start a page; in the document these
        have a page break before them."""
        made = self.doc.add_paragraph(style=style)
        self.count += 1
        if self.after_table and not (style or '').startswith('Heading'):
            made.paragraph_format.space_before = Pt(10)
        self.after_table = False
        if self.starts is None:
            self.bookmark(name_of(f'line-{self.count}'), made, made)
        elif self.count in self.starts:
            made.paragraph_format.page_break_before, made.paragraph_format.space_before = True, Pt(0)
        return made

    # One paragraph. One that "stays" is on the page of what comes next.
    def paragraph(self, text, style=None, stays=False):
        made = self.line(style)
        self.write(made, text)
        self.keep(made, stays)
        return made

    def keep(self, paragraph, stays):
        if stays:
            paragraph.paragraph_format.keep_with_next = True
            self.group = self.group or paragraph
        else:
            self.group = None

    def write(self, paragraph, text, bold=False):
        """A line of a guide: **bold**, [words](address) and email addresses."""
        for i, part in enumerate(together(text).split('**')):
            for n, piece in enumerate(re.split(r'(\[[^\]]+\]\([^)]+\)|[\w.]+@[\w.]+\w)', part)):
                if not piece:
                    continue
                if n % 2:
                    words, address = re.match(r'\[(.+)\]\((.+)\)', piece).groups() if piece[0] == '[' else (piece, 'mailto:' + piece)
                    address = SITE + address if address.startswith('/') else address  # a page of the website itself
                    run = self.link(paragraph, words, address)
                    plain = re.sub(r'^(https://|mailto:)', '', address)
                    if plain != words:  # so that it can be read on paper
                        paragraph.add_run(f' ({plain})')
                else:
                    run = paragraph.add_run(piece)
                if i % 2 or bold:
                    run.bold = True

    def link(self, paragraph, words, address):
        kind = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'
        made = OxmlElement('w:hyperlink')
        made.set(qn('r:id'), paragraph.part.relate_to(address, kind, is_external=True))
        run = paragraph.add_run(words, style='Hyperlink')
        paragraph._p.append(made)
        made.append(run._r)
        return run

    def lower(self, run, points):
        about = run._r.get_or_add_rPr()
        about.insert_element_before(element('w:position', val=round(-2 * points)), 'w:sz', 'w:szCs', 'w:highlight', 'w:u')

    def bookmark(self, name, first, last):
        self.marks += 1
        first._p.insert(1 if first._p.pPr is not None else 0, element('w:bookmarkStart', id=self.marks, name=name))
        last._p.append(element('w:bookmarkEnd', id=self.marks))

    def field_part(self, paragraph, kind=None, code=None):
        run = paragraph.add_run()._r
        if kind:
            run.append(element('w:fldChar', fldCharType=kind))
        else:
            words = OxmlElement('w:instrText')
            words.set(qn('xml:space'), 'preserve')
            words.text = f' {code} '
            run.append(words)

    def field(self, paragraph, code, shown):
        self.field_part(paragraph, 'begin')
        self.field_part(paragraph, code=code)
        self.field_part(paragraph, 'separate')
        paragraph.add_run(shown)
        self.field_part(paragraph, 'end')

    # The blocks of a guide, by their names in parse.ts.
    def heading(self, block):
        self.paragraph(block['text'], 'Heading 2', stays=True)

    def text(self, block):
        self.paragraph(block['text'], stays=block['stays'])

    def note(self, block):
        made = self.line('Guide careful')
        shown = made.add_run().add_picture(sign(), height=Cm(.42))
        shown._inline.docPr.set('descr', 'Important')
        self.lower(made.runs[0], 2)
        made.add_run('\t')
        self.write(made, block['text'])
        self.keep(made, False)

    def bullets(self, block):
        self.items(block, 'List Bullet', 91)

    def steps(self, block):
        self.items(block, 'List Number', 90)

    def items(self, block, style, shape):
        items = block['items']
        self.lists += 1
        made = element('w:num', numId=self.lists)
        made.append(element('w:abstractNumId', val=shape))
        again = element('w:lvlOverride', ilvl=0)
        again.append(element('w:startOverride', val=block.get('start', 1)))
        made.append(again)
        self.doc.part.numbering_part.element.append(made)
        for number, item in enumerate(items):
            line = self.paragraph(item, style, stays=block['stays'] or number == 0 and len(items) > 1)
            place = line._p.get_or_add_pPr().get_or_add_numPr()
            place.get_or_add_ilvl().val = 0
            place.get_or_add_numId().val = self.lists
        line.paragraph_format.space_after = Pt(8)

    def picture(self, block):
        # From WebP to PNG, which every version of Word opens; the portal has few colours, so 256 are enough.
        picture = Image.open(ROOT / 'public/assets/guides' / block['src']).convert('RGB')
        width = min(picture.width * PER_PIXEL, WIDTH, TALLEST * picture.width / picture.height) * self.scales.get(block['src'], 1)
        made = self.line('Guide picture')
        shown = made.add_run().add_picture(as_file(picture.quantize(256, dither=Image.Dither.NONE)), width=Cm(width))
        shown._inline.docPr.set('descr', block['alt'])
        shown._inline.docPr.set('title', block['src'])
        frame = parse_xml(f'<a:ln {nsdecls("a")} w="6350"><a:solidFill><a:srgbClr val="{LINE}"/></a:solidFill></a:ln>')
        shown._inline.find('.//' + qn('pic:spPr')).append(frame)
        self.keep(made, True)
        first, last = self.group, made
        for number, line in enumerate(block['legend'], 1):
            note = self.doc.add_paragraph(style='Guide picture note')
            mark = note.add_run(chr(0x2775 + number) + '\t')  # a white number in a filled circle, as it is drawn on the picture
            mark.font.name, mark.font.size, mark.font.color.rgb = 'Segoe UI Symbol', Pt(12), RGBColor.from_string(RED)
            self.lower(mark, .5)
            self.write(note, line)
            self.keep(note, True)
            last = note
        last.paragraph_format.space_after = Pt(14)
        self.keep(last, False)
        last.paragraph_format.keep_with_next = False
        self.bookmark(name_of('picture-' + Path(block['src']).stem), first, last)

    def table(self, block):
        self.grid([block['head'], *block['rows']])

    def fees(self, block):
        early, regular = self.prices['periods']
        usd = lambda amount: 'N/A' if amount is None else f'USD {amount:,}'
        small = lambda about, key: f'\n{about[key]}' if key in about else ''
        rows = [['Country or territory', '', early['name'] + small(early, 'dates'), regular['name'] + small(regular, 'dates')]]
        for c, category in enumerate(self.prices['categories']):
            for r, row in enumerate(early['rows']):
                if row['prices'][c] is not None:
                    rows.append([None if r else category['name'] + small(category, 'group'), row['label'], usd(row['prices'][c]), usd(regular['rows'][r]['prices'][c])])
        for extra in self.prices['extras']:
            rows.append([extra['label'] + small(extra, 'note'), '', usd(extra['price']), usd(extra['price'])])
        self.grid(rows, [5.4, 2.8, 4.2, 4.2])

    def grid(self, rows, widths=None):
        """A table with thin lines between the rows, its first row repeated on each page. In a cell, a second line is small;
        None belongs to the cell above it."""
        widths = widths or self.widths(rows)
        made = self.doc.add_table(len(rows), len(widths))
        made.autofit = False
        shape = made._tbl.tblPr
        for child in list(shape):
            shape.remove(child)
        lines = element('w:tblBorders')
        for side in ('top', 'bottom', 'insideH'):
            lines.append(element('w:' + side, val='single' if side != 'top' else 'nil', sz=4, space=0, color=LINE))
        room = element('w:tblCellMar')
        for side, size in (('top', 54), ('left', 0), ('bottom', 54), ('right', 140)):
            room.append(element('w:' + side, w=size, type='dxa'))
        for child in (element('w:tblW', w=round(sum(widths) * 567), type='dxa'), lines, element('w:tblLayout', type='fixed'), room,
                      element('w:tblLook', val='0420', firstRow=1, lastRow=0, firstColumn=0, lastColumn=0, noHBand=0, noVBand=1)):
            shape.append(child)
        for column, width in zip(made.columns, widths):
            column.width = Cm(width)
        for r, row in enumerate(rows):
            about = made.rows[r]._tr.get_or_add_trPr()
            about.append(element('w:cantSplit'))
            if r == 0:
                about.append(element('w:tblHeader'))
            for c, text in enumerate(row):
                cell = made.cell(r, c)
                cell.width = Cm(widths[c])
                if text is None:
                    continue
                line = cell.paragraphs[0]
                line.style = 'Guide table'
                line.paragraph_format.keep_with_next = r < len(rows) - 1 and (len(rows) < 20 or r in (0, len(rows) - 2))  # no row alone on a page
                main, _, small = text.partition('\n')
                self.write(line, main, bold=r == 0 or c == 0)
                if small:
                    line.add_run().add_break()
                    under = line.add_run(together(small))
                    under.font.size, under.font.color.rgb = Pt(9), RGBColor.from_string(GREY)
        for r, row in enumerate(rows):
            if row[0] is None:
                made.cell(r - 1, 0).merge(made.cell(r, 0))
        self.group, self.after_table = None, True

    @staticmethod
    def widths(rows):
        """Each column as wide as its longest cell; the longest columns share the room that is left."""
        longest = [max(len(row[c].replace('**', '')) for row in rows) * .19 + .5 for c in range(len(rows[0]))]
        made, left = [0] * len(longest), WIDTH
        for place, c in enumerate(sorted(range(len(longest)), key=longest.__getitem__)):
            made[c] = min(longest[c], left / (len(longest) - place))
            left -= made[c]
        made[-1] += left
        return made



class Word:
    """A hidden Word, which knows where each page ends."""
    PAGE = 3  # what Range.Information is asked for

    def __enter__(self):
        import pythoncom
        import win32com.client
        pythoncom.CoInitialize()
        self.word = win32com.client.DispatchEx('Word.Application')
        self.word.Visible, self.word.DisplayAlerts = False, 0
        return self

    def __exit__(self, *_):
        self.word.Quit(0)

    def look(self, file, find):
        for attempt in range(5):
            try:
                document = self.word.Documents.Open(str(file), False, True)
                break
            except Exception:  # Word is still busy
                if attempt == 4:
                    raise
                time.sleep(1.5)
        document.Repaginate()
        try:
            return find(document)
        finally:
            document.Close(0)

    def page(self, document, place):
        return document.Range(place, place).Information(self.PAGE)

    def ends(self, document, picture):
        """The pages on which a picture, with its steps and notes, starts and ends. In this order: after a change, Word gives
        the right page of the end only when it has been asked for the start."""
        group = document.Bookmarks(name_of('picture-' + Path(picture).stem)).Range
        return self.page(document, group.Start), self.page(document, group.End - 1)

    def sizes(self, document):
        """Makes a picture smaller when it then fits, with its steps and notes, on the page before, which would otherwise stay
        half empty; or when they need more than one page. Gives the new sizes, 1 being as large as it was."""
        pixels = json.loads((ROOT / 'src/guides/pictures.json').read_text())
        sizes = {}
        for number in range(1, document.InlineShapes.Count + 1):
            shape = document.InlineShapes(number)
            if not shape.Title:
                continue
            self.ends(document, shape.Title)
            before = self.page(document, document.Bookmarks(name_of('picture-' + Path(shape.Title).stem)).Range.Start - 1)
            shape.LockAspectRatio = 0
            width, height = shape.Width, shape.Height
            smallest = SMALLEST * pixels[shape.Title][0] / (width / 72 * 2.54)

            def pages(size):
                shape.Width, shape.Height = width * size, height * size
                return self.ends(document, shape.Title)

            for fits in (lambda size: pages(size)[1] == before, lambda size: len(set(pages(size))) == 1):
                if fits(1):
                    break
                if smallest < 1 and fits(smallest):
                    small, large = smallest, 1
                    for _ in range(5):
                        middle = (small + large) / 2
                        small, large = (middle, large) if fits(middle) else (small, middle)
                    sizes[shape.Title] = round(small - .005, 3)
                    pages(sizes[shape.Title])
                    break
            else:
                pages(1)
        return sizes

    def pages(self, document):
        marks = [mark for mark in document.Bookmarks if not mark.Name.startswith((name_of('picture-'), name_of('line-')))]
        return {mark.Name: self.page(document, mark.Range.Start) for mark in marks}

    def starts(self, document):
        """The numbers of the paragraphs that start a page."""
        name, found, last = name_of('line-'), set(), 1
        for place, number in sorted((mark.Range.Start, int(mark.Name[len(name):])) for mark in document.Bookmarks if mark.Name.startswith(name)):
            page = self.page(document, place)
            if page > last:
                found.add(number)
            last = page
        return found


def main():
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument('guide', help='the name of a file in src/guides, without .md')
    options.add_argument('document', type=Path, help='where to save the Word document')
    options.add_argument('--pdf', action='store_true', help='also save the finished PDF beside it (needs Word)')
    chosen = options.parse_args()
    target = chosen.document.resolve()
    read = subprocess.run(['node', '--no-warnings', '--input-type=module', '-e', READ, '--', f'src/guides/{chosen.guide}.md'],
                          cwd=ROOT, capture_output=True, encoding='utf-8')
    if read.returncode:
        sys.exit(read.stderr)
    text = json.loads(read.stdout)

    def build(file, sizes=None, pages=None, starts=None):
        Guide(chosen.guide, text['guide'], text['fees'], sizes or {}, pages or {}, starts).doc.save(file)
        return file

    try:
        import win32com.client  # noqa: F401
    except ImportError:
        build(target, starts=set())
        print(f'{target.name}: saved. Word works out the page numbers when the document is opened.')
        return
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder, Word() as word:
        sizes = word.look(build(Path(folder) / 'first.docx'), word.sizes)
        pages, starts = word.look(build(Path(folder) / 'second.docx', sizes), lambda document: (word.pages(document), word.starts(document)))
        build(target, sizes, pages, starts)

        def check(document):
            if chosen.pdf:
                # With its title, its sections as bookmarks, and tags for screen readers; Word leaves these out unless asked.
                document.ExportAsFixedFormat(str(target.with_suffix('.pdf')), 17, IncludeDocProps=True, CreateBookmarks=1, DocStructureTags=True)
            shown = [document.InlineShapes(number).Title for number in range(1, document.InlineShapes.Count + 1)]
            divided = [name for name in shown if name and len(set(word.ends(document, name))) > 1]
            return document.ComputeStatistics(2), word.pages(document) == pages, divided

        count, right, divided = word.look(target, check)
    print(f'{target.name}: {count} pages, {target.stat().st_size // 1024} KB. Smaller pictures: {sizes or "none"}.')
    if divided or not right:
        sys.exit(f'Look at it again: the page numbers of the contents are {"right" if right else "not right"}; on two pages: {divided or "none"}.')


if __name__ == '__main__':
    main()
