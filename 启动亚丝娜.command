#!/bin/zsh
cd -- "${0:A:h}"
python3 scripts/serve_asuna.py
result=$?
if (( result != 0 )); then
  echo "启动失败，请查看上方提示。按回车关闭。"
  read
fi
exit $result
