"""Generate the WebKitGTK punctuation fallback once with fonttools 4.46."""
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

font = TTFont('/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc', fontNumber=0)
assert font['name'].getDebugName(1) == 'Noto Serif CJK JP'
features = font['GSUB'].table.FeatureList.FeatureRecord
vertical = next(f.Feature for f in features if f.FeatureTag == 'vrt2')
mapping = {}
for index in vertical.LookupListIndex:
    for sub in font['GSUB'].table.LookupList.Lookup[index].SubTable:
        mapping.update(sub.mapping)
chars = 'ー―‥…⋯、。〈〉《》「」『』【】〔〕〖〗〘〙〚〛〜～（）［］｛｝，．ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ'
cmap = font.getBestCmap()
glyphs = {ord(c): mapping[cmap[ord(c)]] for c in chars if cmap[ord(c)] in mapping}
# WebKitGTK rotates these characters in mixed text orientation.
for c in '―‥…⋯':
    glyphs[ord(c)] = cmap[ord(c)]
glyphs[ord('—')] = cmap[ord('―')]
assert all(ord(c) in glyphs for c in 'ー、。「」')
for table in font['cmap'].tables:
    if table.isUnicode() and table.format in (4,12):
        table.cmap = glyphs.copy()
options = subset.Options()
options.layout_features = []
options.name_IDs = [0,1,2,3,4,5,6,13,14]
options.drop_tables += ['GSUB','GPOS','BASE','GDEF']
sub = subset.Subsetter(options=options)
sub.populate(unicodes=glyphs)
sub.subset(font)
for name in font['name'].names:
    if name.nameID in (1,3,4,6):
        name.string = 'TsuzuriVertical'.encode(name.getEncoding())
font['CFF '].cff.fontNames = ['TsuzuriVertical']
font.flavor = 'woff'
font.save(Path(__file__).resolve().parents[1] / 'VerticalTextEditor/Editor/vertical.woff')
