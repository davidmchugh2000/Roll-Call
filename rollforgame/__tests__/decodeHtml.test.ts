import { decodeHtml } from '@/services/xmlParser';

describe('decodeHtml', () => {
  it('decodes accented named entities and numeric ones', () => {
    expect(decodeHtml('Caf&eacute; &#233;t&#xE9;')).toBe('Café été');
    expect(decodeHtml('&Eacute;tienne &ntilde; &euro;')).toBe('Étienne ñ €');
  });

  it('keeps the basic and double-encoded cases', () => {
    expect(decodeHtml('Rock &amp; Roll')).toBe('Rock & Roll');
    expect(decodeHtml('Tzolk&amp;apos;in &amp;#039;x&#039;')).toBe("Tzolk'in 'x'");
    expect(decodeHtml('&lt;b&gt; &quot;q&quot;')).toBe('<b> "q"');
  });

  it('leaves unknown names as written', () => {
    expect(decodeHtml('&bogus; plain')).toBe('&bogus; plain');
  });
});
