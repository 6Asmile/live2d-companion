"""Run from the dedicated SoulX environment with a prepared job directory."""
import os
from pathlib import Path
import sys
from types import SimpleNamespace


def main():
    os.environ.update(CUDA_VISIBLE_DEVICES='-1', HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1')
    root, work = (Path(x).resolve() for x in sys.argv[1:])
    sys.path.insert(0, str(root/'SoulX'))
    import torch
    from accelerate import init_empty_weights
    from cli.inference import SoulXSinger, load_config, process

    torch.set_num_threads(min(4, os.cpu_count() or 1))
    torch.manual_seed(318)
    config = load_config(str(root/'SoulX/soulxsinger/config/soulxsinger.yaml'))
    # Keep the checkpoint file-backed and avoid a second copy of all weights.
    with init_empty_weights():
        model = SoulXSinger(config)
    state = torch.load(root/'weights/soul/model.pt', weights_only=True, map_location='cpu', mmap=True)
    model.load_state_dict(state['state_dict'], strict=True, assign=True)
    model.eval()
    args = SimpleNamespace(control='score', device='cpu', use_fp16=False, auto_shift=False,
                           pitch_shift=0, phoneset_path=str(root/'SoulX/soulxsinger/utils/phoneme/phone_set.json'),
                           save_dir=str(work/'vocal'), prompt_wav_path=str(work/'prompt/reference.wav'),
                           prompt_metadata_path=str(work/'prompt.json'), target_metadata_path=str(work/'score.json'))
    with torch.inference_mode():
        process(args, config, model)


if __name__ == '__main__':
    main()
