"""a tiny random llama-architecture GGUF (about 250 KB) with a byte tokenizer and a tool-aware chat template: proves loading and generating, not quality.
   Its output layer favours plain letters, so what it writes is always valid text. usage: mkgguf.py <out.gguf> (needs: pip install gguf numpy)"""
import sys, numpy as np, gguf
out=sys.argv[1]; D,L,H,FF=32,1,4,64; rng=np.random.default_rng(7)
toks=[b'<unk>',b'<s>',b'</s>']; types=[2,3,3]; scores=[0.0,0.0,0.0]
for i in range(256): toks.append(b'<0x%02X>'%i); types.append(6); scores.append(0.0)
for i,c in enumerate('▁etaoinshrdlucmfwypvbgkjqxzETAOINSHRDLUCMFWYPVBGKJQXZ0123456789.,!?:;\'"()-\n'): toks.append(c.encode()); types.append(1); scores.append(-float(i+1))
V=len(toks); w=gguf.GGUFWriter(out,'llama'); w.add_name('Tiny Forge Test'); w.add_context_length(4096); w.add_embedding_length(D); w.add_block_count(L); w.add_feed_forward_length(FF); w.add_head_count(H); w.add_head_count_kv(H); w.add_layer_norm_rms_eps(1e-5); w.add_rope_dimension_count(D//H); w.add_vocab_size(V); w.add_file_type(0)
w.add_tokenizer_model('llama'); w.add_token_list(toks); w.add_token_scores(scores); w.add_token_types(types); w.add_bos_token_id(1); w.add_eos_token_id(2); w.add_unk_token_id(0); w.add_add_bos_token(True)
w.add_chat_template("{% for m in messages %}{{ m['role'] + ': ' + m['content'] + '\n' }}{% endfor %}{% if add_generation_prompt %}{{ 'assistant: ' }}{% endif %}")
f=lambda *s:(rng.standard_normal(s)*0.1).astype(np.float32)
w.add_tensor('token_embd.weight',f(V,D)); w.add_tensor('output_norm.weight',np.ones(D,np.float32)); O=f(V,D); O[:3+256]*=0.01; O[3+256:]*=60; w.add_tensor('output.weight',O)
for i in range(L):
    p='blk.%d.'%i
    for n,s in [('attn_norm',None),('ffn_norm',None),('attn_q',(D,D)),('attn_k',(D,D)),('attn_v',(D,D)),('attn_output',(D,D)),('ffn_gate',(FF,D)),('ffn_up',(FF,D)),('ffn_down',(D,FF))]: w.add_tensor(p+n+'.weight',np.ones(D,np.float32) if s is None else f(*s))
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
