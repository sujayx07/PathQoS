# Thin wrappers around demo.sh. Linux targets need root.
.PHONY: setup check test train demo report serve stop dashboard

setup:      ; sudo bash scripts/setup.sh
check:      ; sudo ./demo.sh check
test:       ; sudo ./demo.sh test
train:      ; sudo ./demo.sh train
demo:       ; sudo ./demo.sh all
report:     ; sudo ./demo.sh report
serve:      ; sudo ./demo.sh serve
stop:       ; sudo ./demo.sh stop
dashboard:  ; npm install && npm run dev
