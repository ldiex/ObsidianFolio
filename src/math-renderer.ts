// Self-contained MathJax TeX -> SVG renderer bundled directly via mathjax-full ESM.
// Uses the live activeWindow/activeDocument so SVG.measureTextNode() computes real
// bounding boxes for CJK glyphs (detached DOMParser documents collapse getBBox() to 0).
// Zero runtime <script> injection, zero eval(), zero iframe sandbox.

import {
  HTMLAdaptor,
  type MinDocument,
  type MinHTMLElement,
  type MinText,
  type MinWindow,
} from 'mathjax-full/js/adaptors/HTMLAdaptor.js';
import type { Handler } from 'mathjax-full/js/core/Handler.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { SVG } from 'mathjax-full/js/output/svg.js';

export const MATH_CJK_FONT =
  '"Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "SimSun", "STSong", "PingFang SC", "Microsoft YaHei", serif';

type MjNode = MinHTMLElement<MjNode, MjText>;
type MjText = MinText<MjNode, MjText>;
type MjDoc = MinDocument<MjNode, MjText>;

interface ConvertOptions {
  display: boolean;
  em: number;
  ex: number;
  containerWidth: number;
}

interface MjMathDocument {
  document: MjDoc;
  convert(math: string, options: ConvertOptions): unknown;
}

export class MathRenderer {
  private adaptor: HTMLAdaptor<MjNode, MjText, MjDoc> | null = null;
  private handler: Handler<MjNode, MjText, MjDoc> | null = null;
  private tex: TeX<MjNode, MjText, MjDoc> | null = null;
  private doc: MjMathDocument | null = null;
  private boundDocument: Document | null = null;

  private ensureReady(): { doc: MjMathDocument; tex: TeX<MjNode, MjText, MjDoc> } {
    const win = activeWindow;
    const dom = activeDocument;
    if (!this.doc || !this.tex || !this.adaptor) {
      const adaptor = new HTMLAdaptor<MjNode, MjText, MjDoc>(
        win as unknown as MinWindow<MjNode, MjDoc>,
      );
      const handler = RegisterHTMLHandler(adaptor);
      const tex = new TeX<MjNode, MjText, MjDoc>({ packages: AllPackages });
      const svg = new SVG<MjNode, MjText, MjDoc>({
        fontCache: 'none',
        unknownFamily: MATH_CJK_FONT,
      });
      const doc = mathjax.document(dom, {
        InputJax: tex,
        OutputJax: svg,
      }) as unknown as MjMathDocument;
      this.adaptor = adaptor;
      this.handler = handler;
      this.tex = tex;
      this.doc = doc;
      this.boundDocument = dom;
    } else if (this.boundDocument !== dom) {
      // Re-bind when Obsidian moves focus to a popout window
      this.adaptor.window = win as unknown as MinWindow<MjNode, MjDoc>;
      this.adaptor.document = dom as unknown as MjDoc;
      this.doc.document = dom as unknown as MjDoc;
      this.boundDocument = dom;
    }
    return { doc: this.doc, tex: this.tex };
  }

  convertToSvgElement(texStr: string, display: boolean): SVGElement | null {
    const { doc, tex } = this.ensureReady();
    const opts: ConvertOptions = {
      display: !!display,
      em: 16,
      ex: 8,
      containerWidth: 1200,
    };
    const run = (): Element | null => {
      const result = doc.convert(texStr, opts);
      const winEl = (activeWindow as unknown as { Element?: typeof Element }).Element;
      if (winEl && result instanceof winEl) return result;
      return result instanceof Element ? result : null;
    };
    let node = run();
    let errEl = node?.querySelector('[data-mjx-error]');
    if (errEl && /multiply defined/i.test(errEl.getAttribute('data-mjx-error') || '')) {
      tex.reset();
      node = run();
      errEl = node?.querySelector('[data-mjx-error]');
    }
    if (!node || errEl) return null;
    const orig = node.querySelector('svg');
    return orig ? (orig.cloneNode(true) as SVGElement) : null;
  }

  dispose(): void {
    if (this.handler) {
      try {
        mathjax.handlers.unregister(this.handler);
      } catch {
        /* ignore */
      }
    }
    this.handler = null;
    this.adaptor = null;
    this.tex = null;
    this.doc = null;
    this.boundDocument = null;
  }
}
