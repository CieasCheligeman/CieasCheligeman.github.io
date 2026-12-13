# HopeNoLie (Candor): credits and licenses

> **Website demo note:** this copy of the site does not include any of the detection models,
> datasets or the `engine`, `models`, `vendor` and `research` folders named below. They belong
> to the full version.

HopeNoLie stands on other people's work: open detection models, the base models under
them, public test data, research papers and open-source software. This file names all of
them, says what each one does here, and gives the license as published by its authors.

Compiled 2026-12-13. Licenses come from each project's Hugging Face or GitHub page as of
that date. Authors can change them, so check the linked page before you redistribute
anything. **This file is not legal advice.**

HopeNoLie is an independent project. It isn't affiliated with or endorsed by anyone named
below.

---

## 1. Detectors used by the live site

### Text: the Deep check ensemble (`engine/deep.py`)

| Detector | Repository | License | Built on | Role in HopeNoLie |
|---|---|---|---|---|
| **Vanguard AI Text Detector** | [ShantanuT01/vanguard-ai-text-detector](https://huggingface.co/ShantanuT01/vanguard-ai-text-detector) | MIT | ModernBERT-large (Answer.AI / LightOn, Apache-2.0) | Deep check member. The input is whitespace-normalised first. |
| **Tropa-mini AI Text Detector** | [wasitaigeneratedcom/tropa-mini-ai-text-detector](https://huggingface.co/wasitaigeneratedcom/tropa-mini-ai-text-detector) (WasItAIGenerated) | Apache-2.0 | Fine-tune of desklib/ai-text-detector-v1.01 | Deep check member |
| **Desklib AI Text Detector v1.01** | [desklib/ai-text-detector-v1.01](https://huggingface.co/desklib/ai-text-detector-v1.01) | MIT | DeBERTa-v3-large (Microsoft, MIT) | Loaded and scored. Its weight is 0 in the v2 calibration. |
| **Fakespot RoBERTa AI Text Detector v1** | [fakespot-ai/roberta-base-ai-text-detection-v1](https://huggingface.co/fakespot-ai/roberta-base-ai-text-detection-v1) (Mozilla Fakespot) | Apache-2.0 | RoBERTa-base (Facebook AI, MIT) | Deep check member. Inputs go through the authors' `clean_text()`. |

The ensemble weights and thresholds in `engine/deep-calibration.json` are HopeNoLie's own
fit (`engine/calibrate.py`), made on the data listed in section 4.

### Text: in-browser fallback (`js/model.js`, `models/fakespot-ai-detector/`)

| Detector | Repository | License | Notes |
|---|---|---|---|
| **Fakespot AI detector, ONNX int8** | [hbhanushali/fakespot-ai-detector-onnx](https://huggingface.co/hbhanushali/fakespot-ai-detector-onnx) | Apache-2.0 | Quantized conversion of the Fakespot model above. It is bundled in this folder, so the Apache-2.0 terms apply to redistribution: keep the license and the attribution in `models/fakespot-ai-detector/MODEL_CARD.txt`. |

### Images: the image Deep check (`engine/image_deep.py`)

| Model | Repository | License | Role |
|---|---|---|---|
| **Community Forensics frontier detector (2026-08)** | [Thermostatic/community-forensics-frontier-detector-2026-08](https://huggingface.co/Thermostatic/community-forensics-frontier-detector-2026-08) | MIT | The AI-image detector. HopeNoLie re-implements the ViT-S/16-384 in plain PyTorch and loads these weights. Its parity with the published ONNX file was checked. The authors describe it as an independent fine-tune and not an official OwensLab release. |
| **Community Forensics 384** (base model) | [OwensLab/commfor-model-384](https://huggingface.co/OwensLab/commfor-model-384) · code: [JeongsooP/Community-Forensics](https://github.com/JeongsooP/Community-Forensics) | MIT | Base of the detector above. Also downloaded locally. |
| **CLIP ViT-B/32** | [openai/clip-vit-base-patch32](https://huggingface.co/openai/clip-vit-base-patch32) · code: [openai/CLIP](https://github.com/openai/CLIP) | MIT (per the openai/CLIP repository; the Hugging Face page lists no license tag) | Not a detector. It sorts each image by kind (photo, art or document) so the right threshold is used. OpenAI's model card describes the model as intended for research. |

**Papers to cite:**
- Jeongsoo Park and Andrew Owens, *Community Forensics: Using Thousands of Generators to
  Train Fake Image Detectors*, CVPR 2025.
- Alec Radford et al., *Learning Transferable Visual Models From Natural Language
  Supervision* (CLIP), ICML 2021.

### Rule-based signals (`js/text-engine.js`, `js/emotion.js`, `js/image-engine.js`)

The writing-pattern rules, the stock-phrase list, the image heuristics and every
calibration were written for HopeNoLie. They are not taken from another detector.

---

## 2. Detectors downloaded and tested but not used

| Detector | Repository | License | What happened |
|---|---|---|---|
| **Binoculars** (zero-shot method) | Method and code: [ahans30/Binoculars](https://github.com/ahans30/Binoculars) | BSD-3-Clause | Benchmark run stopped after about 100 of 1,814 texts: too slow and heavy for a 16 GB laptop. Partial scores are in `research/bench-2026-11-17/scores/binoculars_qwen1.5b.json`. Paper: Abhimanyu Hans et al., *Spotting LLMs With Binoculars: Zero-Shot Detection of Machine-Generated Text*, ICML 2024. |
| ↳ observer model **Qwen2.5-1.5B** | [Qwen/Qwen2.5-1.5B](https://huggingface.co/Qwen/Qwen2.5-1.5B) (Alibaba Qwen) | Apache-2.0 | Used as the Binoculars model pair. Still in `research/hf-cache` (about 5.8 GB together with the Instruct model). |
| ↳ performer model **Qwen2.5-1.5B-Instruct** | [Qwen/Qwen2.5-1.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct) | Apache-2.0 | As above |
| **rasbt AI text detector (ModernBERT)** | [rasbt/ai-text-detector-modernbert](https://huggingface.co/rasbt/ai-text-detector-modernbert) | Apache-2.0 | Download incomplete; the model failed to load and was never scored. An empty folder remains in `research/hf-cache`. |
| **TMR AI text detector** | [Oxidane/tmr-ai-text-detector](https://huggingface.co/Oxidane/tmr-ai-text-detector) | MIT | The original model behind the ONNX conversion below |
| ↳ ONNX conversion | [onnx-community/tmr-ai-text-detector-ONNX](https://huggingface.co/onnx-community/tmr-ai-text-detector-ONNX) | MIT | Tested in the browser and rejected. Both the int8 and the full-precision weights scored nearly everything 93–98% AI, including the U.S. Constitution and Mark Twain. |

---

## 3. Detectors and detection services the site discusses

These are named in the site's text (the "About the numbers" section and the background
section of `index.html`). HopeNoLie uses none of them, and none of their code or models
is included. The names are trademarks of their owners, used here only to identify them.

| Name | Where it appears | Source cited |
|---|---|---|
| **Pangram Labs** | "About the numbers" | [Pangram on false positives](https://www.pangram.com/blog/all-about-false-positives-in-ai-detectors); [Fast Company on Pangram](https://www.fastcompany.com/91598497/pangram-is-here-to-call-out-your-ai-slop-habit) |
| **Originality.ai** | "About the numbers" | [Originality.ai trust & transparency](https://originality.ai/trust-transparency) |
| **GPTZero** | "About the numbers" (as the source of a rival benchmark) | [GPTZero's comparison](https://gptzero.me/news/gptzero-vs-copyleaks-vs-originality/) |
| **Copyleaks** | Named in the GPTZero comparison linked above | same |
| **Workado** (formerly Content at Scale) | FTC order on its "98 percent" accuracy claim | [Federal Register, 2025-05-02](https://www.govinfo.gov/content/pkg/FR-2025-05-02/html/2025-07617.htm) |
| **OpenAI AI Text Classifier** (withdrawn in July 2023) | Background section | OpenAI's public announcement |
| **Turnitin AI detector** | Background section (disabled by Vanderbilt University in 2023) | Vanderbilt's public statement |
| The seven detectors in Liang et al. (2023) | Background section | Weixin Liang et al., *GPT detectors are biased against non-native English writers*, *Patterns* 4(7), 2023. The study's data files cover GPTZero, ZeroGPT, Originality.ai, Sapling, Quill, Crossplag and the OpenAI RoBERTa detector on Hugging Face. |

### Detectors named only in third-party material we downloaded

The WasItAIGenerated benchmark's README (`research/image-bench-2026-12/wasitai/README.md`)
has a leaderboard that names the detectors below. HopeNoLie never downloaded or ran them.
They're listed so this file is complete. The scores in that table are WasItAIGenerated's,
not ours.

WasItAIGenerated V3 and V2 · ZeroGPT (TruthScan engine) ·
`haywoodsloan/ai-image-detector-deploy` · OmniAID (CLIP) ·
`Smogy/SMOGY-Ai-images-detector` · `Ateeqq/ai-vs-human-image-detector` · DDA (NeurIPS
2025) · `Organika/sdxl-detector` · `dima806/ai_vs_human_generated_image_detection` ·
`Cyberdon360/ai-vs-real-image-detector` · `umm-maybe/AI-image-detector`

---

## 4. Test and calibration data

The data was used only offline, to benchmark detectors and set thresholds. None of it is
served to visitors. Files under `research/` that contain it stay under their own licenses.

### Text benchmark (`research/bench-2026-11-17/`)

| Dataset | License | Credit |
|---|---|---|
| [textsightai/ai-text-detection-benchmark-2026](https://huggingface.co/datasets/textsightai/ai-text-detection-benchmark-2026) | CC BY-SA 4.0 | TextSight AI |
| [mild-rgb/eli5-human-vs-ai](https://huggingface.co/datasets/mild-rgb/eli5-human-vs-ai) | CC BY 4.0 | mild-rgb (AI answers only were used) |
| [rasbt/human-vs-ai-50k](https://huggingface.co/datasets/rasbt/human-vs-ai-50k) | "other" (see dataset card) | Sebastian Raschka |
| [liamdugan/raid](https://huggingface.co/datasets/liamdugan/raid) · [code](https://github.com/liamdugan/raid) | MIT | Liam Dugan et al., *RAID: A Shared Benchmark for Robust Evaluation of Machine-Generated Text Detectors*, ACL 2024 |

### Human-writing false-flag set (`research/human-test-2026-11-23/`)

| Data | Source | License / status | Credit |
|---|---|---|---|
| TOEFL essays (real and GPT-4-polished) and the stored detector outputs | [Weixin-Liang/ChatGPT-Detector-Bias](https://github.com/Weixin-Liang/ChatGPT-Detector-Bias) | No license file in the repository | Liang et al., *Patterns*, 2023 (cited above) |
| ELLIPSE English-learner essays | [scrosseye/ELLIPSE-Corpus](https://github.com/scrosseye/ELLIPSE-Corpus) | No license file in the repository; the corpus is described by its authors as CC BY-NC-SA 4.0. Check before reuse. | Scott Crossley et al., the ELLIPSE corpus |
| Enron work emails | [Yale-LILY/aeslc](https://huggingface.co/datasets/Yale-LILY/aeslc) | Listed as "unknown" | Rui Zhang and Joel Tetreault, *This Email Could Save Your Life: Introducing the Task of Email Subject Line Generation*, ACL 2019. Source emails: the public Enron corpus. |
| r/philosophy comments | [HuggingFaceGECLM/REDDIT_comments](https://huggingface.co/datasets/HuggingFaceGECLM/REDDIT_comments) | No license tag. The comments belong to their Reddit authors. | Hugging Face GECLM; Reddit users |
| Pascal's *Pensées* (English translation) | [Project Gutenberg eBook #18269](https://www.gutenberg.org/ebooks/18269) | Public domain in the U.S.; Project Gutenberg license for the eBook file | Blaise Pascal; Project Gutenberg |

### Image benchmark (`research/image-bench-2026-12/`)

| Data | License | Credit |
|---|---|---|
| [wasitaigeneratedcom/frontier-image-video-bench-2026-10](https://huggingface.co/datasets/wasitaigeneratedcom/frontier-image-video-bench-2026-10), public split | "mixed-cc": per-file CC0, public domain, CC BY or CC BY-SA, with author and source in `metadata.csv` | WasItAIGenerated, plus the photographers named per file |
| [limingcv/HumanArt](https://huggingface.co/datasets/limingcv/HumanArt) (selected shards, art categories only) | No license tag on Hugging Face. See the dataset's own terms before reuse. | Xuan Ju et al., *Human-Art: A Versatile Human-Centric Dataset Bridging Natural and Artificial Scenes*, CVPR 2023 |
| [davanstrien/nasa_concept_art](https://huggingface.co/datasets/davanstrien/nasa_concept_art) | NASA image usage guidelines (generally not copyrighted in the U.S.; NASA doesn't endorse this project) | NASA; dataset compiled by Daniel van Strien |
| Wikimedia Commons photos (a few pre-2022 phone photos) | Each file's own Commons license | The individual photographers, via [Wikimedia Commons](https://commons.wikimedia.org) |
| Screenshots in `screens/` and `screens_cgi/` | Made for this project | HopeNoLie |

The Community Forensics detector itself was trained by its authors on
`OwensLab/CommunityForensics` and `Thermostatic/frontier-synthetic-images-2026`. HopeNoLie
did not download those training sets.

---

## 5. Screening questionnaires (`screen.html`)

| Instrument | Rights holder | Terms |
|---|---|---|
| **ASRS v1.1** (Adult ADHD Self-Report Scale) | © World Health Organization; developed by Ronald Kessler, Lenard Adler et al. (2005) with the WHO Workgroup on Adult ADHD | Reproduced verbatim for free, non-commercial self-screening. See [hcp.med.harvard.edu/ncs/asrs.php](https://www.hcp.med.harvard.edu/ncs/asrs.php). |
| **AQ-10** (adult) | © Autism Research Centre, University of Cambridge; Carrie Allison, Bonnie Auyeung and Simon Baron-Cohen (2012), *J. Am. Acad. Child Adolesc. Psychiatry* 51(2) | Reproduced verbatim for free, non-commercial use. See [autismresearchcentre.com/tests](https://www.autismresearchcentre.com/tests/). |

---

## 6. Software

### Shipped with the site (`vendor/`)

| Software | Version | License | Notice file |
|---|---|---|---|
| [Transformers.js](https://github.com/huggingface/transformers.js) (Hugging Face) | 3.8.1 | Apache-2.0 | `vendor/transformers-3.8.1/LICENSE.txt` |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (Microsoft) | 1.22.0-dev | MIT | `vendor/transformers-3.8.1/LICENSE-onnxruntime.txt` |

### Python engine (`research/venv`; runs locally and is not redistributed)

| Package | Version | License |
|---|---|---|
| PyTorch | 2.8.0 | BSD-3-Clause |
| Hugging Face Transformers | 4.57.6 | Apache-2.0 |
| huggingface_hub | 0.36.2 | Apache-2.0 |
| tokenizers | 0.22.2 | Apache-2.0 |
| safetensors | 0.7.0 | Apache-2.0 |
| accelerate | 1.10.1 | Apache-2.0 |
| sentencepiece | 0.2.2 | Apache-2.0 |
| tiktoken | 0.14.0 | MIT |
| protobuf | 6.33.6 | BSD-3-Clause |
| NumPy | 2.0.2 | BSD-3-Clause |
| SciPy | 1.13.1 | BSD-3-Clause |
| scikit-learn | 1.6.1 | BSD-3-Clause |
| Pillow | 11.3.0 | MIT-CMU (HPND) |
| pillow-heif | 1.1.1 | BSD-3-Clause. Its wheels bundle libheif (LGPL-3.0) and the x265 encoder (GPL-2.0), so check those terms before shipping the engine to others. |
| pyarrow | 21.0.0 | Apache-2.0 |
| onnxruntime | 1.19.2 | MIT |

### Fonts

The site uses fonts already installed with macOS (Snell Roundhand, Hoefler Text, Cochin and
Didot). No font files are bundled or downloaded, and the page's CSP blocks web fonts.

---

## 7. HopeNoLie's own code

The site code (HTML, CSS, JavaScript and `serve.py`), the `engine/` Python, the rules and
all calibration files were written for this project. **No license has been chosen for them
yet.** Until the author picks one, all rights are reserved.

Before you publish or share HopeNoLie, keep these terms in mind:

- **Apache-2.0** (Tropa-mini, both Fakespot models, Transformers.js): keep their license
  and attribution notices with any copy you distribute.
- **MIT** (Vanguard, Desklib, Community Forensics, CLIP, ONNX Runtime): keep their
  copyright and permission notice with any copy you distribute.
- **ASRS v1.1 and AQ-10:** licensed for free, non-commercial use only. Charging for the
  site would need permission from WHO and from the Autism Research Centre.
- **ELLIPSE (CC BY-NC-SA)** and the unlicensed datasets in section 4 shouldn't be
  redistributed. They live only in `research/`, so leave that folder out of any public
  copy.
