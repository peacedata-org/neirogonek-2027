from data import cache
import onnx
from onnxconverter_common import float16
for name in ['mdx','ctc']:
 m=onnx.load(cache/'v2'/(name+'.onnx'))
 m=float16.convert_float_to_float16(m,keep_io_types=True)
 for n in m.graph.node:
  if n.op_type=='Cast' and n.name.startswith('/wav2vec2'):
   for a in n.attribute:
    if a.name=='to' and a.i==1:a.i=10
 onnx.save(m,cache/'v2'/(name+'16.onnx'))
