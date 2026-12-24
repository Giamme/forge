# Third-party notices

Speak is forge's, under forge's MIT licence. It is built on the works below, which keep their own.

## In this folder

- `vendor/kale/`: the library of **Kale TTS 1**, unchanged (KaleComputer,
  [kale-tts-1-tiny](https://huggingface.co/KaleComputer/kale-tts-1-tiny), Apache-2.0; the licence is in
  `vendor/kale/LICENSE`). In it:
  - `frontend/dizione/`: the rules for numbers, dates, times, units and short forms, a port of those of **dizione**
    (github.com/n4ze3m/dizione, Apache-2.0). `homographs.data.js` comes from **tiny-voca**
    (github.com/n4ze3m/tiny-voca, Apache-2.0), trained on the **Wikipedia Homograph Data**
    (github.com/google-research-datasets/WikipediaHomographData, Apache-2.0; Gorman, Mazovetskiy and Nikolaev,
    LREC 2018). It holds words and weights, and no text of Wikipedia.
  - `frontend/ettin.js`: the tokenizer of the **Ettin** encoder, written anew by Kale's authors.
- `vendor/ort.wasm.bundle.min.mjs` and `vendor/ort-wasm-simd-threaded.mjs`: **ONNX Runtime Web** 1.31.1, as its npm
  package has them (github.com/microsoft/onnxruntime, MIT).
- `samples/`: the ten voices saying their names, made with that model.

## In the model

The app fetches the model when somebody asks for it. The manifest names each file, its address and its hash. The model
has these works in it, or comes from them:

- **Kale TTS 1 tiny** (Apache-2.0): the weights, the voices and the word lists.
- **Kokoro-82M** (hexgrad, huggingface.co/hexgrad/Kokoro-82M, Apache-2.0): the side that reads began as Kokoro's, and
  the table of sounds (`tokenizer.json`) is Kokoro's.
- **Maya-1** (Maya Research, huggingface.co/maya-research/maya1, Apache-2.0): all the sound that the voices learned from
  was made with it, from descriptions in words. Every voice is made up and is nobody's. Its rules for use hold here
  too: no impersonation, and never present the sound as the recording of a person. That sound was decoded with **SNAC**
  (MIT, Copyright (c) 2023 Descript, Copyright (c) 2024 Hubert Siuzdak).
- **StyleTTS2** (github.com/yl4579/StyleTTS2, MIT, Copyright (c) 2023 Aaron (Yinghao) Li) and **kikiri-tts**
  (github.com/semidark/kikiri-tts, Apache-2.0): the code that it was trained with.
- **Ettin encoder 17M** (github.com/JHU-CLSP/ettin-encoder-vs-decoder, MIT): its weights are part of the model, and
  `ettin-tokenizer.json` is its tokenizer.
- **CMUdict** (github.com/cmusphinx/cmudict): the word lists (`frontend/words/lexicon.tsv`, `en-gb/lexicon.tsv`) and
  what guesses the other words (`g2p.bin`) are made from it.
- **Britfone** 3.0.1 (github.com/JoseLlarena/Britfone, MIT): the British word list uses it.

`ort-wasm-simd-threaded.wasm` comes with it, from the same version of ONNX Runtime Web as the modules above.

## Their texts

The Apache License 2.0 is in `vendor/kale/LICENSE`.

### ONNX Runtime Web 1.31.1

```
MIT License

Copyright (c) Microsoft Corporation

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

### Ettin encoder

```
MIT License

Copyright (c) 2025 Johns Hopkins University Center for Language and Speech Processing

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

### Britfone

```
MIT License

Copyright (c) 2017 Jose Llarena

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

### CMUdict

```
Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
   The contents of this file are deemed to be source code.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in
   the documentation and/or other materials provided with the
   distribution.

This work was supported in part by funding from the Defense Advanced
Research Projects Agency, the Office of Naval Research and the National
Science Foundation of the United States of America, and by member
companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
the contributions of many volunteers to the expansion and improvement of
this dictionary.

THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
