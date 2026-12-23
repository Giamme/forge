# Third-party notices

Imagine is forge's, under forge's MIT licence. It is built on the works below, which keep their own.

## In this folder

- `vendor/diffusers.min.js`: **@huggingface/diffusers** 0.0.1-preview.2, unchanged, as its npm package has it (Copyright
  2026 Hugging Face, Apache-2.0; the licence is in `vendor/LICENSE`). In it:
  - **@huggingface/tokenizers** 0.2.0 (Apache-2.0).
  - **@huggingface/jinja** 0.5.13 (MIT, Copyright (c) 2023 Hugging Face).
  - the decoding of GGUF files and its tables from **llama.cpp** (github.com/ggml-org/llama.cpp, MIT, Copyright (c)
    2023-2026 The ggml authors).
- `vendor/kernels.json`: the programs that this library runs on the graphics card, from Hugging Face's **webgpu-kernels**
  (huggingface.co/kernels/webgpu-kernels, Apache-2.0), in one file. `com.xenova.GgufLinear` has tables of **llama.cpp**
  in it, whose licence is beside them as `iq-codebooks.LICENSE.txt`.
- `looks/*.webp` and `samples/*.webp`: drawn for Imagine with the model below.

## In the model

The app fetches the model when somebody asks for it. The manifest names each file, its address and its hash.

- **Bonsai Image 4B**, ternary (Prism ML, huggingface.co/prism-ml/bonsai-image-ternary-4B-mlx-2bit, Copyright
  2026-present Prism ML, Inc., Apache-2.0). Created using Bonsai Image by Prism ML. It is built from
  - **FLUX.2 [klein] 4B** (Copyright 2026 Black Forest Labs, huggingface.co/black-forest-labs/FLUX.2-klein-4B,
    Apache-2.0), and
  - **Qwen3-4B** (Copyright 2024 Alibaba Cloud, huggingface.co/Qwen/Qwen3-4B, Apache-2.0), which reads the words.

ComfyUI and the models it draws with are the user's own, with licences of their own.

## Their texts

The Apache License 2.0 is in `vendor/LICENSE`.

### @huggingface/jinja 0.5.13 and llama.cpp

```
MIT License

Copyright (c) 2023 Hugging Face
Copyright (c) 2023-2026 The ggml authors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
