; A-Station SysEx monitor for OS 3.0.01 (built on Novation's 2.1.02 by build.py). H8/300H, advanced mode.
; Linked at 0xF000 in the RAM copy of the OS. Design: our notes, "SysEx monitor (OS 3.0.01)"; the public part is
; https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/a-station.
;
; Request:  F0 00 20 29 01 40 <ch> 08 <op> a0 a1 a2 a3 n0 n1 [payload] F7
;           address = a0 | a1<<7 | a2<<14 | a3<<21 (24 bits used), n = n0 | n1<<7
;           payload (poke, call) = 2n nibbles, high nibble first
; Reply:    F0 00 20 29 01 40 7F 08 <op|0x40> ...  F7, or 08 7F <op> <code> on refusal
;   ping 00: 40 <ver hi> <ver lo> 'A' 'S' 'M' '1'
;   peek 01: 41 a0 a1 a2 a3 n0 n1 <2n nibbles>                       n = 1..256
;   poke 02: 42 a0 a1 a2 a3 <sum of the bytes read back, & 0x7F>       n = 1..128, never 0x200000-0x3FFFFF
;   call 03: 43 a0 a1 a2 a3 <er0 as 5 x 7 bits, LSB first>             n = 0/4/8/12 bytes -> er0, er1, er2
; Refusal codes: 01 unknown op, 02 bad length, 03 address refused, 04 odd call address.
; OS 3.0.05 (DSPLOAD2; UNTESTED, emulated only) adds to 3.0.04, in section .ops5 at OPS5 (0xDE00, the top of the
; staging RAM, below dspload), so a page can send a DSP program with no raw poke or call:
;   stage 0D: 4D <sum & 0x7F>       address = where in the staging RAM, n = 1..128, payload = the bytes; only into
;                                    0xB400..OPS5 (refused 03 otherwise, 02 for n)
;   gate 0E: 4E                      address 1: open the gate (the stock code drives our program: its keys, knobs and
;                                    MIDI), after Y:0x2B = 3 is written to our program so the stock code re-sends its
;                                    effects; only with our program loaded and the gate on (else 09); address 0: close
;                                    it again (only after 0E opened it, else 09); n = 0; refused 05 while the demo plays.
;                                    Ops 09 and 0C close a gate 0E opened before they run.
; OS 3.0.04 (DSPLOAD; UNTESTED, emulated only, never flashed) adds, with dspload.s at 0xE000:
;   load DSP 09: 49 00 (loaded)      address = blob, n = its length, payload = nonce (2 bytes); refused 02, 03, 05
;                                    (demo playing), 06 (blob refused), 08 (a blob an earlier load used: that load
;                                    ran), 07 (the DSP did not answer; the gate stays on)
;   DSP write 0A: 4A <words>         address = H8 DSP address (bit 15 Y), payload 3..126 bytes, a multiple of 3
;   DSP read 0B: 4B <6 nibbles>      address = Y address 0..0x15FF
;   0A and 0B refuse 05 while the demo plays, 09 with no program of ours loaded (the gate off), 07 when this or an
;   earlier wait timed out (until the next load)
;   stock DSP 0C: 4C                 back to the stock program and the current sound (dspload.s dl_stock); no payload
;                                    (n = 0, else 02); refused 05 (demo playing), 09 (the stock program runs already),
;                                    06 (the OS's copy of the stock program is not stock: nothing changed), 07 (no
;                                    answer, or a wrong one: the gate stays on)
;
; Hooks (build.py writes them; each replaces one 4-byte instruction pair of the stock code):
;   0x29A6  cmp.b #3,r0l / bhi 0x2972   ->  jmp @mon_hdr    (header complete, type < 0x40)
;   0x29E0  cmp.b #3,r0l / beq 0x2A56   ->  jmp @mon_data   (data complete, dispatch by type)
; A new op: add its number to the dispatch in do_op and, if it takes a payload, to needs_payload.

        .h8300h
        .section .text

RESET_STATE = 0x2972    ; stock: SysEx state 0, byte routing off, rts
HDR_CONT    = 0x29AA    ; stock: length r1 -> 0xB0BA, next state (collect data), rts
GLOBALS_RX  = 0x2A56    ; stock: type 03 (globals) received
SEND        = 0x0FD0    ; stock: queue byte r0h for MIDI out (keeps every register)
LED         = 0x0D3A    ; stock: blink the MIDI LED (as the dump senders do)

STATE  = 0xB0BC         ; SysEx collector state (0 idle, 1 header, 2 six bytes, 3 data)
ROUTE  = 0xAE7F         ; MIDI parser: data bytes still due (set from the status table 0x228E; 1 for SysEx routing)
LEN    = 0xB0BA         ; data bytes wanted in state 3
COUNT  = 0xAFB8         ; data bytes collected
PTR    = 0xAFB4         ; where the next one goes
BUF    = 0xAFBA         ; data buffer (0x100 bytes free before LEN)
TYPE   = 0xB0BE         ; type, then op, a0, a1, a2, a3 (the six bytes after the channel)
TPL    = 0x130          ; stock header template: 00 20 29 01 40 7F; version word at 0x138

MONTYPE = 0x08
OPB    = TYPE+1
BUF1   = BUF+1
ADDRB  = TYPE+2

        .global mon_hdr
        .global mon_data

; ---- 0x29A6: the six bytes after the channel are in; r0l = type (2..0x3F here), r1 = stock length
mon_hdr:
        cmp.b   #3,r0l
        bhi     1f
        jmp     @HDR_CONT:24
1:      cmp.b   #MONTYPE,r0l
        beq     2f
        jmp     @RESET_STATE:24
2:      mov.b   @OPB:32,r0l        ; op
        mov.b   r0l,@mon_op:32
        mov.l   #ADDRB,er0           ; a0..a3, LSB first
        jsr     @get28:24
        mov.l   er2,@mon_addr:32
        mov.b   #1,r0l
        mov.b   r0l,@mon_phase:32
        mov.w   #2,r1                   ; first collect n0 n1
        jmp     @HDR_CONT:24

; ---- 0x29E0: state 3 complete (the stock code has already called RESET_STATE); r0l = type
mon_data:
        cmp.b   #3,r0l
        bne     1f
        jmp     @GLOBALS_RX:24
1:      cmp.b   #MONTYPE,r0l
        beq     2f
        rts
2:      mov.l   er4,@-er7
        mov.l   er5,@-er7
        mov.l   er6,@-er7
        mov.b   @mon_phase:32,r0l
        cmp.b   #1,r0l
        bne     run                     ; phase 2: the payload is in BUF
        ; phase 1: n0 n1 are in BUF
        mov.b   @BUF1:32,r1l
        sub.b   r1h,r1h
        shll.w  r1
        shll.w  r1
        shll.w  r1
        shll.w  r1
        shll.w  r1
        shll.w  r1
        shll.w  r1
        mov.b   @BUF:32,r0l
        or.b    r0l,r1l
        mov.w   r1,@mon_n:32
        jsr     @needs_payload:24       ; -> Z clear if a payload must follow; r1 = its nibble count
        beq     run
        ; collect 2n more bytes: re-arm state 3 and the parser's routing
        mov.w   r1,@LEN:32
        sub.w   r0,r0
        mov.w   r0,@COUNT:32
        mov.l   #BUF,er0
        mov.l   er0,@PTR:32
        mov.b   #3,r0l
        mov.b   r0l,@STATE:32
        mov.b   #1,r0l
        mov.b   r0l,@ROUTE:32
        mov.b   #2,r0l
        mov.b   r0l,@mon_phase:32
        bra     out
run:    sub.b   r0l,r0l
        mov.b   r0l,@mon_phase:32
        jsr     @do_op:24
out:    mov.l   @er7+,er6
        mov.l   @er7+,er5
        mov.l   @er7+,er4
        rts

; needs_payload: op in mon_op, n in mon_n. Returns Z set = run now; Z clear = collect r1 = 2n bytes first.
; A length that is wrong for the op runs now and do_op refuses it.
needs_payload:
        mov.w   @mon_n:32,r1
        beq     np_no                   ; no payload
        mov.b   @mon_op:32,r0l
        .ifdef DEMO3
        cmp.b   #6,r0l                  ; keys: 2..16 bytes
        beq     5f
        cmp.b   #8,r0l                  ; knob: 2 bytes
        beq     6f
        .ifdef DSPLOAD
        cmp.b   #9,r0l                  ; load DSP: the payload is the nonce, 2 bytes, whatever n says
        beq     7f
        cmp.b   #0x0A,r0l               ; DSP write: n bytes, 3..126
        beq     4f
        .ifdef DSPLOAD2
        cmp.b   #0x0D,r0l               ; stage (3.0.05): n bytes, 1..128, as a poke
        beq     1f
        .endif
        .endif
        .endif
        cmp.b   #2,r0l                  ; poke
        beq     1f
        cmp.b   #3,r0l                  ; call
        bne     np_no
        cmp.w   #12,r1
        bhi     np_no
        bra     2f
1:      cmp.w   #128,r1
        bhi     np_no
2:      add.w   r1,r1                   ; 2n nibbles; Z clear (r1 > 0)
        rts
        .ifdef DEMO3
5:      cmp.w   #16,r1
        bhi     np_no
        bra     2b
6:      cmp.w   #2,r1
        bne     np_no
        bra     2b
        .ifdef DSPLOAD
7:      mov.w   #4,r1                   ; 4 nibbles; Z clear
        rts
4:      cmp.w   #126,r1
        bhi     np_no
        bra     2b
        .endif
        .endif
np_no:  sub.w   r1,r1                   ; Z set
        rts

; ---- run the op
do_op:
        mov.b   @mon_op:32,r0l
        cmp.b   #0,r0l
        beq     op_ping
        cmp.b   #1,r0l
        .ifdef DSPLOAD
        beq     op_peek:16              ; ops 09-0B push it out of 8-bit reach (3.0.01-3.0.03 keep their bytes)
        .else
        beq     op_peek
        .endif
        cmp.b   #2,r0l
        beq     op_poke:16              ; out of 8-bit reach (build.py checks every branch)
        cmp.b   #3,r0l
        bne     1f
        jmp     @op_call:24
1:
        .ifdef DEMO3
        cmp.b   #4,r0l
        bne     1f
        jmp     @op_play:24
1:      cmp.b   #5,r0l
        bne     1f
        jmp     @op_stop:24
1:      cmp.b   #6,r0l
        bne     1f
        jmp     @op_keys:24
1:      cmp.b   #7,r0l
        bne     1f
        jmp     @op_panel:24
1:      cmp.b   #8,r0l
        bne     1f
        jmp     @op_knob:24
1:
        .ifdef DSPLOAD
        cmp.b   #9,r0l
        bne     1f
        .ifdef DSPLOAD2
        jmp     @x_load:24              ; 3.0.05: through .ops5, which closes a gate 0E opened (R14 review)
        .else
        jmp     @op_dsp_load:24
        .endif
1:      cmp.b   #0x0A,r0l
        bne     1f
        jmp     @op_dsp_write:24
1:      cmp.b   #0x0B,r0l
        bne     1f
        jmp     @op_dsp_read:24
1:      cmp.b   #0x0C,r0l
        bne     1f
        .ifdef DSPLOAD2
        jmp     @x_stock:24
        .else
        jmp     @op_dsp_stock:24
        .endif
1:
        .ifdef DSPLOAD2
        jmp     @op_ext:24              ; 0D and 0E (3.0.05) live in .ops5 at 0xDE00, below dspload
        .endif
        .endif
        .endif
        mov.b   #1,r4l
        jmp     @refuse:24

op_ping:
        mov.b   #0x40,r4l
        jsr     @reply_head:24
        mov.b   @0x138:32,r0h
        jsr     @SEND:24
        mov.b   @0x139:32,r0h
        jsr     @SEND:24
        mov.b   #'A',r0h
        jsr     @SEND:24
        mov.b   #'S',r0h
        jsr     @SEND:24
        mov.b   #'M',r0h
        jsr     @SEND:24
        mov.b   #'1',r0h
        jsr     @SEND:24
        jmp     @reply_end:24

op_peek:
        mov.w   @mon_n:32,r5
        beq     bad_len
        cmp.w   #256,r5
        bhi     bad_len
        mov.l   @mon_addr:32,er4
        mov.l   er4,er0
        jsr     @end_ok:24              ; addr + n must stay inside 24 bits
        bcs     bad_addr
        mov.b   #0x41,r4l
        jsr     @reply_head_addr:24
        mov.w   @mon_n:32,r5
        mov.b   r5l,r0h
        and.b   #0x7F,r0h
        jsr     @SEND:24
        mov.w   r5,r0
        shll.w  r0                      ; bits 7..13 -> r0h
        and.b   #0x7F,r0h
        jsr     @SEND:24
        mov.l   @mon_addr:32,er4
1:      mov.b   @er4+,r6l
        mov.b   r6l,r0h
        shlr.b  r0h
        shlr.b  r0h
        shlr.b  r0h
        shlr.b  r0h
        jsr     @SEND:24
        mov.b   r6l,r0h
        and.b   #0x0F,r0h
        jsr     @SEND:24
        dec.w   #1,r5
        bne     1b
        jmp     @reply_end:24

bad_len:
        mov.b   #2,r4l
        jmp     @refuse:24
bad_addr:
        mov.b   #3,r4l
        jmp     @refuse:24

op_poke:
        mov.w   @mon_n:32,r5
        beq     bad_len
        cmp.w   #128,r5
        bhi     bad_len
        mov.l   @mon_addr:32,er4
        mov.l   er4,er0
        jsr     @end_ok:24
        bcs     bad_addr
        ; refuse anything touching the flash, 0x200000-0x3FFFFF: start < 0x400000 and end > 0x200000
        cmp.l   #0x400000,er4
        bhs     2f
        mov.l   er4,er0
        extu.l  er5
        add.l   er5,er0                 ; end
        cmp.l   #0x200000,er0
        bhi     bad_addr
2:      mov.w   @mon_n:32,r5
        mov.l   #BUF,er6
        mov.l   @mon_addr:32,er4
3:      mov.b   @er6+,r0h
        and.b   #0x0F,r0h
        shll.b  r0h
        shll.b  r0h
        shll.b  r0h
        shll.b  r0h
        mov.b   @er6+,r0l
        and.b   #0x0F,r0l
        or.b    r0l,r0h
        mov.b   r0h,@er4
        inc.l   #1,er4
        dec.w   #1,r5
        bne     3b
        ; read back and sum
        mov.w   @mon_n:32,r5
        mov.l   @mon_addr:32,er4
        sub.b   r6l,r6l
4:      mov.b   @er4+,r0l
        add.b   r0l,r6l
        dec.w   #1,r5
        bne     4b
        mov.b   #0x42,r4l
        jsr     @reply_head_addr:24
        mov.b   r6l,r0h
        and.b   #0x7F,r0h
        jsr     @SEND:24
        jmp     @reply_end:24

op_call:
        mov.w   @mon_n:32,r5
        beq     1f
        cmp.w   #4,r5
        beq     1f
        cmp.w   #8,r5
        beq     1f
        cmp.w   #12,r5
        beq     1f
        jmp     @bad_len:24
1:
        .ifdef DEMO3
        mov.b   @d_playing:32,r0l
        beq     1f
        mov.b   #5,r4l
        jmp     @refuse:24
1:
        .endif
        mov.l   @mon_addr:32,er4
        btst    #0,r4l
        beq     2f
        mov.b   #4,r4l
        jmp     @refuse:24
2:      sub.l   er0,er0                 ; args not sent are 0
        mov.l   er0,@mon_args:32
        mov.l   er0,@mon_arg1:32
        mov.l   er0,@mon_arg2:32
        mov.w   @mon_n:32,r5            ; 0, 4, 8 or 12 bytes
        shlr.w  r5
        shlr.w  r5                      ; longs
        beq     5f
        mov.l   #BUF,er0
        mov.l   #mon_args,er6
6:      jsr     @get_long:24
        mov.l   er2,@er6
        add.l   #4,er6
        dec.w   #1,r5
        bne     6b
5:
        mov.l   @mon_args:32,er0
        mov.l   @mon_arg1:32,er1
        mov.l   @mon_arg2:32,er2
        jsr     @er4
        mov.l   er0,@mon_args:32        ; result
        mov.b   #0x43,r4l
        jsr     @reply_head_addr:24
        mov.l   @mon_args:32,er4
        mov.b   #5,r5l
3:      mov.b   r4l,r0h
        and.b   #0x7F,r0h
        jsr     @SEND:24
        mov.b   #7,r5h
4:      shlr.l  er4
        dec.b   r5h
        bne     4b
        dec.b   r5l
        bne     3b
        jmp     @reply_end:24

; get_long: er0 -> 8 nibbles; returns er2 = the long, er0 advanced by 8 (unused slots of BUF read as 0 bits)
get_long:
        sub.l   er2,er2
        mov.b   #8,r1l
1:      shll.l  er2
        shll.l  er2
        shll.l  er2
        shll.l  er2
        mov.b   @er0+,r1h
        and.b   #0x0F,r1h
        or.b    r1h,r2l
        dec.b   r1l
        bne     1b
        rts

; get28: er0 -> four 7-bit bytes, LSB first; returns er2 = the value (28 bits)
get28:
        sub.l   er2,er2
        mov.b   @(3,er0),r2l
        jsr     @shl7or:24
        mov.b   @(2,er0),r3l
        jsr     @or7:24
        mov.b   @(1,er0),r3l
        jsr     @or7:24
        mov.b   @er0,r3l
        jsr     @or7:24
        rts
; or7: er2 = er2 << 7 | (r3l & 0x7F)
or7:    mov.b   #7,r1h
1:      shll.l  er2
        dec.b   r1h
        bne     1b
        and.b   #0x7F,r3l
        or.b    r3l,r2l
        rts
shl7or: and.b   #0x7F,r2l
        rts

; end_ok: er0 = address, r5 = n; carry set if address >= 0x1000000 or address + n > 0x1000000
end_ok:
        cmp.l   #0x1000000,er0
        bhs     1f
        mov.w   r5,r1
        extu.l  er1
        add.l   er1,er0
        cmp.l   #0x1000000,er0
        bhi     1f
        andc    #0xFE,ccr                ; clear carry
        rts
1:      orc     #0x01,ccr                ; set carry
        rts

; refuse: r4l = code
refuse:
        mov.b   r4l,r6l
        mov.b   #0x7F,r4l
        jsr     @reply_head:24
        mov.b   @mon_op:32,r0h
        and.b   #0x7F,r0h
        jsr     @SEND:24
        mov.b   r6l,r0h
        jsr     @SEND:24
        jmp     @reply_end:24

; reply_head: F0, the template's 00 20 29 01 40 7F, 08, r4l
reply_head:
        jsr     @LED:24
        mov.b   #0xF0,r0h
        jsr     @SEND:24
        mov.l   #TPL,er1
        mov.b   #6,r2l                  ; counter: not part of er1 (review B2)
1:      mov.b   @er1+,r0h
        jsr     @SEND:24
        dec.b   r2l
        bne     1b
        mov.b   #MONTYPE,r0h
        jsr     @SEND:24
        mov.b   r4l,r0h
        jsr     @SEND:24
        rts

; reply_head_addr: reply_head, then a0..a3 as received
reply_head_addr:
        jsr     @reply_head:24
        mov.l   #ADDRB,er1
        mov.b   #4,r2l
1:      mov.b   @er1+,r0h
        and.b   #0x7F,r0h
        jsr     @SEND:24
        dec.b   r2l
        bne     1b
        rts

reply_end:
        mov.b   #0xF7,r0h
        jsr     @SEND:24
        rts

        .ifdef DEMO_OUT
; 3.0.02: the demo player sends channel-10 events out of MIDI OUT, whole, instead of playing them.
; Hook 0x4D1E (in the player's event handler 0x4D0A, after FF/F0/F7 are dealt with; r0l = the byte just read,
; er4 = the next byte of the song):  mov.b r0l,r0l / bpl 0x4D26  ->  jmp @demo_ev
; Stock goes on at 0x4D22 (bsr 0x4E0C: the status, with the unit's Rx channel, into the parser) or, for a data byte
; where a status is due, at 0x4D26. A channel-10 event never reaches the parser, so its state (and the data count
; the player reads from 0xAE7F at 0x4D26) is untouched. The bytes go out as they are in the song (status 99, 89,
; B9 ...), through the stock queue SEND, which keeps every register; r1 is free here (0x4D0A's caller keeps
; nothing in it: the stock path calls the parser). Data counts: C0-DF one byte, 80-BF and E0-EF two.
DEMO_STATUS = 0x4D22    ; stock: bsr 0x4E0C, then the data bytes
DEMO_DATA   = 0x4D26    ; stock: a data byte where a status is due
        .global demo_ev
demo_ev:
        mov.b   r0l,r0l
        bpl     7f                      ; data byte: as stock
        cmp.b   #0xEF,r0l
        bhi     8f                      ; F1-FE: as stock (the song builder refuses them anyway)
        mov.b   r0l,r1l
        and.b   #0x0F,r1l
        .ifdef DEMO3
        mov.w   @d_mask:32,r2           ; bit n = channel n+1 goes out (default: channel 10 only)
        cmp.b   #8,r1l
        bhs     1f
        btst    r1l,r2l
        beq     8f
        bra     2f
1:      mov.b   r1l,r1h
        and.b   #7,r1h
        btst    r1h,r2h
        beq     8f
2:
        .else
        cmp.b   #9,r1l
        bne     8f                      ; not channel 10: as stock
        .endif
        mov.b   r0l,r0h
        jsr     @SEND:24                ; the status, unchanged
        mov.b   r0l,r1h
        and.b   #0xE0,r1h
        mov.b   #2,r1l
        cmp.b   #0xC0,r1h
        bne     6f
        mov.b   #1,r1l                  ; Cn, Dn: one data byte
6:      mov.b   @er4+,r0h
        jsr     @SEND:24
        dec.b   r1l
        bne     6b
        rts                             ; back to 0x4D0A's caller, er4 past the event
7:      jmp     @DEMO_DATA:24
8:      jmp     @DEMO_STATUS:24
        .endif

        .ifdef DEMO3
; ======================================================================================================== 3.0.03
; Design and the stock facts each hook relies on: our notes, not public (N1-N13, RP1-RP8, DS1-DS13).
; Hooks (build.py writes them; each replaces one 4-byte instruction, or one handler pointer in a RAM table):
;   jsr  0x4C10 bsr 0x49DC  -> d_start   the player starts (AUDITION, op 04, FA, a call)
;   jsr  0x4C74 bsr 0x4D3C  -> d_first   the first delta (or, on FB, the saved position)
;   jsr  0x4C78 bsr 0x4D5A  -> d_tick    every pass of the player's loop: MIDI in, clock follow, clock out
;   jsr  0x4CA2 jsr 0x420   -> d_key     the player's key read: a stop request reads as an AUDITION press
;   jsr  0x4CCC bsr 0x6A00  -> d_end     the player ends: notes-off, FC, the resume point
;   jsr  0x33D4 bsr 0x3566  -> d_main    the main loop: start the player on a request
;   jsr  0x0E96 bsr 0x1D5A  -> d_f8      MIDI receive interrupt, on an incoming F8: count it, stamp it
;   long 0xA602 0x4DE8 -> d_eot, 0xA608 0x4DD8 -> d_tempo, 0xA638 0x4DD2 -> d_meta   (song metas 2F, 51, 7F)
;   long 0x9D00 0x2CC6 -> d_fa, 0x9D06 0x2CCC -> d_fb, 0x9D0C 0x2CCC -> d_fc         (incoming FA, FB, FC)
GETRX   = 0x0E1C        ; next received byte: r6h = 1 and r6l = byte, 0 = none, other = the overflow flag
RXRESET = 0x0DF8        ; empty the receive ring (the main loop does this on an overflow)
PARSE   = 0x225E        ; the MIDI parser, byte in r6l
MSCNT   = 0xFFFD20      ; ms counter (long), the 1 kHz interrupt
SONGT   = 0xFFFE5A      ; song clock in 1/4096 tick, + STEP every ms
STEP    = 0xFFFE5E
DUE     = 0xB314        ; the next event is due at this song clock
CLOCK   = 0x0F10        ; send one F8 now, ahead of the queue (keeps every register)
KEYPUT  = 0x064C        ; r6 = key event word into the key ring (clobbers er4, er5)
CS      = 0xA330        ; global 10, clock source: 0 A, 1 I, 2 E, 3 IS, 4 ES
MENU    = 0xB122        ; the AUDITION key starts the demo only when this is 0
MODE    = 0xB11A        ; panel mode: 0 Program, 1 Rx ch, 2 Tx ch, 3 Utility, 4 Save
FIRST   = 0x239016      ; the demo song's first delta
P_START = 0x4C10
P_DELTA = 0x4D3C
P_DUE   = 0x4D5A
P_KEYS  = 0x0420
P_END   = 0x6A00
P_MAIN  = 0x3566
P_F8    = 0x1D5A
P_EOT   = 0x4DE8
P_TEMPO = 0x4DD8
P_LFO   = 0x2CC6
P_VLQ   = 0x4D6E        ; er4 -> er0 = a variable-length number, er4 past it (clobbers er1)
P_TOPARSE = 0x4E0C      ; the player's own path into the parser: r0l = a byte (a status gets the Rx channel); keeps er4
TXNOW   = 0xFFFE73      ; the transmit interrupt sends this byte, when not 0, ahead of the queue (0x0F6C)
SCR0    = 0xFFFFB2
KNOBRING = 0xA88A       ; 256 words, write index KNOBW (& 0x1FE), written by the A/D interrupt
KNOBW   = 0xA886

        .global d_start, d_first, d_tick, d_key, d_end, d_main, d_f8, d_eot, d_tempo, d_meta, d_fa, d_fb, d_fc

; ---- the player starts (any registers may matter to 0x49DC's caller: keep them)
d_start:
        mov.l   er0,@-er7
        mov.l   er1,@-er7
        mov.b   #1,r0l
        mov.b   r0l,@d_playing:32
        sub.b   r0l,r0l
        mov.b   r0l,@req_stop:32
        mov.b   r0l,@by_fc:32
        mov.b   r0l,@req_restart:32
        mov.b   r0l,@in_need:32
        mov.b   r0l,@in_sysex:32
        mov.b   r0l,@in_rs:32
        mov.b   @resuming:32,r0h
        bne     1f
        mov.b   r0l,@d_flags:32         ; a new start: no loop, no clock out, channel 10 out (as 3.0.02)
        mov.b   r0l,@d_clkout:32
        mov.w   #0x0200,r1
        mov.w   r1,@d_mask:32
1:      mov.b   @CS:32,r0l              ; follow incoming clock? E, ES: yes; I, IS: no; A: if an F8 came in 500 ms
        cmp.b   #2,r0l
        beq     2f
        cmp.b   #4,r0l
        beq     2f
        mov.b   r0l,r0l
        bne     3f
        mov.l   @MSCNT:32,er0
        mov.l   @f_ms:32,er1
        sub.l   er1,er0
        cmp.l   #500,er0
        bhs     3f
2:      mov.b   #1,r0l
        bra     4f
3:      sub.b   r0l,r0l
4:      mov.b   r0l,@d_follow:32
        mov.w   @f_cnt:32,r0
        mov.w   r0,@f_seen:32
        mov.b   @latched:32,r1l         ; started by FA or FB: count from the F8s when it came in (review 3)
        beq     5f
        mov.w   @f_latch:32,r0
5:      mov.w   r0,@f_latch:32
        inc.w   #1,r0
        mov.w   r0,@f_c0:32             ; the next F8 is position 0
        sub.b   r1l,r1l
        mov.b   r1l,@latched:32
        mov.b   r1l,@stop_fc:32
        mov.b   r1l,@req_play:32        ; a request not yet taken up is superseded (review 2, 5)
        mov.b   r1l,@req_resume:32
        mov.l   @f_ms:32,er0
        mov.l   er0,@f_seenms:32
        sub.w   r0,r0
        mov.w   r0,@d_lastclk:32
        mov.l   @er7+,er1
        mov.l   @er7+,er0
        jmp     @0x49DC:24

; ---- 0x4C74: the stock start has set the clock, the default tempo and er4; er0, er1 are free (0x4D3C clobbers them)
d_first:
        mov.b   @d_follow:32,r0l
        beq     1f
        sub.l   er0,er0
        mov.l   er0,@STEP:32            ; following: the clock moves only with incoming F8 (d_follow_step)
1:      mov.b   @resuming:32,r0l
        bne     2f
        jmp     @P_DELTA:24
2:      sub.b   r0l,r0l                 ; FB: carry on from where FC stopped it
        mov.b   r0l,@resuming:32
        mov.l   @r_er4:32,er4
        stc     ccr,@-er7
        orc     #0xC0,ccr
        mov.l   @r_due:32,er0
        mov.l   er0,@DUE:32
        mov.l   @r_now:32,er0
        mov.l   er0,@SONGT:32
        mov.w   @f_cnt:32,r0
        mov.w   r0,@f_seen:32
        mov.w   @f_latch:32,r0          ; the F8 count when the FB came in (d_start kept it)
        mov.w   @r_n:32,r1
        sub.w   r1,r0
        mov.w   r0,@f_c0:32             ; position r_n then, r_n + 1 at the next F8
        mov.l   @f_ms:32,er0
        mov.l   er0,@f_seenms:32
        ldc     @er7+,ccr
        mov.w   @SONGT:32,r0
        mov.w   r0,@d_lastclk:32
        rts

; ---- every pass of the player's loop. er4 = the next event (keep, unless restarting); er0-er3 free; keep er5, er6.
; Returns as 0x4D5A does: carry set = nothing due yet.
d_tick:
        mov.l   er5,@-er7
        mov.l   er6,@-er7
        mov.l   er4,@-er7               ; the parser sets er4 (0x2324) on every message it completes (review 1)
        mov.l   er3,@-er7
        jsr     @d_drain:24
        mov.l   @er7+,er3
        mov.l   @er7+,er4
        mov.b   r0l,@d_busy:32
        bne     1f                      ; an incoming message is open: a restart waits for the next pass
        mov.b   @req_restart:32,r0l     ; FA while following: from the top
        beq     1f
        sub.b   r0l,r0l
        mov.b   r0l,@req_restart:32
        jsr     @notes_off:24           ; what sounds now would hang (review 4)
        mov.l   #FIRST,er4
        stc     ccr,@-er7
        orc     #0xC0,ccr
        sub.l   er0,er0
        mov.l   er0,@SONGT:32
        mov.l   er0,@DUE:32
        mov.w   @f_latch:32,r1          ; the F8 count when the FA came in (review 3)
        inc.w   #1,r1
        mov.w   r1,@f_c0:32
        ldc     @er7+,ccr
        mov.w   r0,@d_lastclk:32
        jsr     @P_DELTA:24             ; the first delta
1:      mov.b   @d_follow:32,r0l
        beq     2f
        jsr     @d_follow_step:24
2:      mov.b   @d_clkout:32,r0l
        beq     3f
        mov.w   @SONGT:32,r0            ; whole clocks (16 ticks) so far
        mov.w   @d_lastclk:32,r1
        cmp.w   r1,r0
        beq     3f
        bhi     4f
        mov.w   r0,@d_lastclk:32        ; the clock went back (loop, restart)
        bra     3f
4:      mov.b   @TXNOW:32,r2l           ; a priority byte (FA) not yet sent: this F8 waits a pass (review 11)
        bne     3f
        inc.w   #1,r1                   ; one F8 a pass
        mov.w   r1,@d_lastclk:32
        jsr     @CLOCK:24
3:      mov.l   @er7+,er6
        mov.l   @er7+,er5
        mov.b   @d_busy:32,r0l
        beq     5f
        orc     #0x01,ccr               ; an incoming message is open: song events wait (d_drain)
        rts
5:      jmp     @P_DUE:24

; ---- following: each incoming F8 is 16 ticks; between them the clock runs at the rate measured from the last ones
d_follow_step:
        stc     ccr,@-er7
        orc     #0xC0,ccr               ; f_cnt/f_ms (receive interrupt) and SONGT (1 kHz interrupt) held still
        mov.w   @f_cnt:32,r0
        mov.l   @f_ms:32,er1
        mov.w   @f_seen:32,r2
        cmp.w   r2,r0
        beq     8f
        mov.w   r0,@f_seen:32
        sub.w   r2,r0                   ; r0 = new clocks
        mov.l   @f_seenms:32,er2
        mov.l   er1,@f_seenms:32
        sub.l   er2,er1                 ; er1 = ms they took
        cmp.w   #4,r0
        bhi     8f
        cmp.l   #1000,er1
        bhi     8f
        mov.w   r0,r2
        add.w   r2,r2
        extu.l  er2
        cmp.l   er2,er1
        blo     8f                      ; under 2 ms a clock: noise
        mov.w   r0,e0
        sub.w   r0,r0                   ; er0 = clocks << 16 (1/4096 tick: 16 ticks a clock)
        divxu.w r1,er0                  ; r0 = per ms (fits: at most 32768)
        extu.l  er0
        mov.l   er0,@STEP:32
8:      mov.w   @f_cnt:32,r0
        mov.w   @f_c0:32,r1
        sub.w   r1,r0                   ; n = clocks since position 0
        cmp.w   #0xFFFF,r0
        beq     9f                      ; FA seen, no F8 yet: hold at 0
        mov.w   r0,e0
        sub.w   r0,r0                   ; er0 = n << 16
        mov.l   @SONGT:32,er1
        cmp.l   er0,er1
        bhs     1f
        mov.l   er0,er1                 ; behind the clock: catch up
1:      add.l   #0xFFFF,er0
        cmp.l   er0,er1
        bls     2f
        mov.l   er0,er1                 ; never past the next clock: no F8, no progress
2:      mov.l   er1,@SONGT:32
        bra     7f
9:      sub.l   er1,er1
        mov.l   er1,@SONGT:32
7:      ldc     @er7+,ccr
        rts

; ---- MIDI in while the demo plays, byte by byte into the parser. The parser has one state for the song's events
; and for MIDI in, so an incoming message must never be cut by a song event: while one is open (a SysEx, or a
; message with data bytes still to come) d_drain returns r0l = 1 and the song waits (at most 300 ms). An incoming
; running-status byte gets its own status put back first. Mirrors the parser: any status byte, realtime included,
; ends a SysEx (0x2268). Clobbers er0-er2, er6.
d_drain:
1:      jsr     @GETRX:24
        cmp.b   #1,r6h
        beq     2f
        mov.b   r6h,r6h
        beq     9f:16
        jsr     @RXRESET:24             ; overflow: empty the ring, as the main loop does
        sub.b   r0l,r0l
        mov.b   r0l,@in_need:32
        mov.b   r0l,@in_sysex:32
        bra     9f:16
2:      mov.b   r6l,r0l
        cmp.b   #0xF8,r0l
        blo     3f
        sub.b   r0h,r0h                 ; realtime
        mov.b   r0h,@in_sysex:32
        jsr     @PARSE:24               ; but no refresh of the hold: FE every 300 ms must not keep it (review 2, 2)
        bra     1b
3:      cmp.b   #0xF0,r0l
        bne     4f
        mov.b   #1,r0h
        mov.b   r0h,@in_sysex:32
        sub.b   r0h,r0h
        mov.b   r0h,@in_need:32
        mov.b   r0h,@in_rs:32           ; system common ends running status
        bra     7f:16
4:      cmp.b   #0xF7,r0l
        bne     5f
        sub.b   r0h,r0h
        mov.b   r0h,@in_sysex:32
        mov.b   r0h,@in_rs:32
        bra     8f:16
5:      mov.b   r0l,r0l
        bpl     6f
        sub.b   r0h,r0h                 ; a status 80-EF or F1-F6
        mov.b   r0h,@in_sysex:32
        cmp.b   #0xF0,r0l
        bhs     51f
        mov.b   r0l,@in_rs:32
        bra     52f
51:     mov.b   r0h,@in_rs:32           ; F1-F6 end running status
52:     jsr     @dcount:24
        mov.b   r0h,@in_need:32
        beq     8f:16
        bra     7f:16
6:      mov.b   @in_sysex:32,r0h        ; a data byte
        bne     8f:16
        mov.b   @in_need:32,r0h
        beq     61f
        dec.b   r0h
        mov.b   r0h,@in_need:32
        bra     8f:16
61:     mov.b   @in_rs:32,r0l           ; running status: its status first
        beq     1b:16                      ; none: dropped, as the parser would
        mov.w   r6,@-er7
        mov.b   r0l,r6l
        jsr     @PARSE:24
        mov.w   @er7+,r6
        mov.b   @in_rs:32,r0l
        jsr     @dcount:24
        dec.b   r0h
        mov.b   r0h,@in_need:32
        beq     8f:16
7:
8:      mov.l   @MSCNT:32,er0           ; the hold runs from the last byte in (review 9)
        mov.l   er0,@in_since:32
        jsr     @PARSE:24
        bra     1b:16
9:      mov.b   @in_sysex:32,r0l
        mov.b   @in_need:32,r0h
        or.b    r0h,r0l
        beq     99f
        mov.l   @MSCNT:32,er1
        mov.l   @in_since:32,er2
        sub.l   er2,er1
        cmp.l   #300,er1
        bls     98f
        sub.b   r0l,r0l                 ; open too long: stop waiting (the next song status ends it)
        mov.b   r0l,@in_sysex:32
        mov.b   r0l,@in_need:32
        bra     99f
98:     mov.b   #1,r0l
        rts
99:     sub.b   r0l,r0l
        rts

; dcount: r0l = a status 80-EF or F1-F6; r0h = its data bytes (keeps r0l)
dcount:
        mov.b   r0l,r0h
        and.b   #0xF0,r0h
        cmp.b   #0xC0,r0h
        beq     1f
        cmp.b   #0xD0,r0h
        beq     1f
        cmp.b   #0xF0,r0h
        beq     2f
        mov.b   #2,r0h
        rts
1:      mov.b   #1,r0h
        rts
2:      cmp.b   #0xF2,r0l
        beq     3f
        cmp.b   #0xF1,r0l
        beq     1b
        cmp.b   #0xF3,r0l
        beq     1b
        sub.b   r0h,r0h
        rts
3:      mov.b   #2,r0h
        rts

; ---- the player's key read: a stop request (op 05, FC) is an AUDITION press, so it leaves by the stock stop path
d_key:
        mov.b   @req_stop:32,r6l
        beq     1f
        sub.b   r6l,r6l
        mov.b   r6l,@req_stop:32
        mov.b   @by_fc:32,r6l           ; the resume point is valid only for a stop that came this way (review 5)
        mov.b   r6l,@stop_fc:32
        mov.w   #0x0144,r6
        rts
1:      jmp     @P_KEYS:24

; ---- the player ends (r6l = 0 for 0x6A00; er4 = where the song stopped)
d_end:
        mov.l   er0,@-er7
        mov.l   er1,@-er7
        sub.b   r0l,r0l
        mov.b   r0l,@d_playing:32
        mov.b   @d_clkout:32,r0l
        beq     3f
        mov.b   #0xFC,r0l
        jsr     @rt_now:24              ; ahead of the notes-off in the queue
3:      jsr     @out_notes_off:24       ; the internal part: 0x6A00, next, as stock
        sub.b   r0l,r0l
        mov.b   r0l,@d_clkout:32
        mov.b   @stop_fc:32,r0l         ; FB carries on only after a stop by FC
        mov.b   r0l,@r_valid:32
        beq     4f
        mov.l   er4,@r_er4:32
        mov.l   @DUE:32,er0
        mov.l   er0,@r_due:32
        mov.l   @SONGT:32,er0
        mov.l   er0,@r_now:32
        mov.w   @f_cnt:32,r0
        mov.w   @f_c0:32,r1
        sub.w   r1,r0
        mov.w   r0,@r_n:32
4:      mov.l   @er7+,er1
        mov.l   @er7+,er0
        sub.b   r6l,r6l
        jmp     @P_END:24

; notes_off: All Notes Off on every channel that goes out, and CC 123 into the parser for the part the unit plays
; (0x27D4: CC 123 value 0 calls 0x6A00 and 0x2484, as the player's end does). er4 kept; clobbers er0-er3, er5, er6
; (0x4E0C into the parser). Only where nothing incoming is open (the parser's framing).
notes_off:
        jsr     @out_notes_off:24
        mov.b   #0xB0,r0l
        jsr     @P_TOPARSE:24
        mov.b   #0x7B,r0l
        jsr     @P_TOPARSE:24
        sub.b   r0l,r0l
        jmp     @P_TOPARSE:24

; out_notes_off: B? 7B 00 out of MIDI OUT for every channel in d_mask (keeps every register but ccr)
out_notes_off:
        mov.l   er0,@-er7
        mov.l   er1,@-er7
        mov.w   @d_mask:32,r1
        mov.b   #0xB0,r0l
1:      shlr.w  r1
        bcc     2f
        mov.b   r0l,r0h
        jsr     @SEND:24
        mov.b   #0x7B,r0h
        jsr     @SEND:24
        sub.b   r0h,r0h
        jsr     @SEND:24
2:      inc.b   r0l
        cmp.b   #0xC0,r0l
        bne     1b
        mov.l   @er7+,er1
        mov.l   @er7+,er0
        rts

; rt_now: send realtime byte r0l ahead of the queue, as 0x0F10 does for F8 (keeps every register)
rt_now:
        mov.w   r0,@-er7
        mov.b   r0l,@TXNOW:32
        stc     ccr,r0h
        orc     #0xC0,ccr
        mov.b   #0xF0,r0l
        mov.b   r0l,@SCR0:32
        ldc     r0h,ccr
        mov.w   @er7+,r0
        rts

; ---- the main loop, once a pass: start the player on a request (op 04, FA, FB)
d_main:
        mov.l   er0,@-er7
        mov.b   @req_play:32,r0l
        bne     1f
        mov.b   @req_resume:32,r0l
        beq     9f:16
        sub.b   r0l,r0l
        mov.b   r0l,@req_resume:32
        mov.b   @r_valid:32,r0l
        beq     4f                      ; nothing to resume: dropped, latch with it (review 2, 1)
        mov.b   #1,r0l
        mov.b   r0l,@resuming:32
        bra     2f
1:      sub.b   r0l,r0l
        mov.b   r0l,@req_play:32
        mov.b   r0l,@req_resume:32
        mov.b   r0l,@resuming:32
2:      mov.b   @MENU:32,r0l
        bne     4f
        mov.b   @latched:32,r0l         ; from FA/FB: still in UTILITY? (op 04 starts it from any mode)
        beq     3f
        mov.b   @MODE:32,r0l
        cmp.b   #3,r0l
        beq     3f
4:      sub.b   r0l,r0l                 ; a menu is open, or UTILITY was left: nothing
        mov.b   r0l,@resuming:32
        mov.b   r0l,@latched:32
        bra     9f:16
3:      mov.l   er1,@-er7
        mov.l   er2,@-er7
        mov.l   er3,@-er7
        mov.l   er4,@-er7
        mov.l   er5,@-er7
        mov.l   er6,@-er7
        jsr     @P_START:24
        mov.l   @er7+,er6
        mov.l   @er7+,er5
        mov.l   @er7+,er4
        mov.l   @er7+,er3
        mov.l   @er7+,er2
        mov.l   @er7+,er1
9:      mov.l   @er7+,er0
        jmp     @P_MAIN:24

; ---- receive interrupt, on an incoming F8 (er0-er2 saved by the interrupt; 0x1D5A sets its own r1, r2)
d_f8:
        mov.w   @f_cnt:32,r0
        inc.w   #1,r0
        mov.w   r0,@f_cnt:32
        mov.l   @MSCNT:32,er0
        mov.l   er0,@f_ms:32
        jmp     @P_F8:24

; ---- song metas (er4 = past the type byte; er0-er3 free)
d_eot:                                  ; FF 2F: loop if the song asks for it
        mov.b   @d_flags:32,r0l
        btst    #0,r0l
        bne     1f
        jmp     @P_EOT:24
1:      jsr     @notes_off:24           ; review 4 (song events run only with nothing incoming open)
        mov.l   #FIRST,er4              ; the player reads the first delta next (0x4C8A)
        stc     ccr,@-er7
        orc     #0xC0,ccr
        sub.l   er0,er0
        mov.l   er0,@SONGT:32
        mov.l   er0,@DUE:32
        mov.w   @f_cnt:32,r1
        mov.w   r1,@f_c0:32             ; following: the clock that ends the song begins it again
        ldc     @er7+,ccr
        mov.w   r0,@d_lastclk:32
        rts

d_tempo:                                ; FF 51 03 tt tt tt: ignored while following
        mov.b   @d_follow:32,r0l
        bne     1f
        jmp     @P_TEMPO:24
1:      add.l   #4,er4
        rts

; FF 7F 09 00 20 29 4A 01 m0 m1 m2 fl: channels out (m0 = 1-7, m1 = 8-14, m2 = 15-16, bit 0 first), fl bit 0 loop,
; bit 1 clock out. Any other FF 7F is skipped, as stock.
d_meta:
        jsr     @P_VLQ:24
        mov.l   er4,er3
        add.l   er0,er4
        cmp.l   #9,er0
        bne     9f:16
        mov.l   #d_tag,er1
        mov.b   #5,r2l
1:      mov.b   @er3+,r0l
        mov.b   @er1+,r0h
        cmp.b   r0h,r0l
        bne     9f:16
        dec.b   r2l
        bne     1b
        sub.w   r1,r1
        mov.b   @(2,er3),r1l
        and.b   #0x03,r1l
        mov.b   #7,r2l
2:      shll.w  r1
        dec.b   r2l
        bne     2b
        mov.b   @(1,er3),r0l
        and.b   #0x7F,r0l
        or.b    r0l,r1l
        mov.b   #7,r2l
3:      shll.w  r1
        dec.b   r2l
        bne     3b
        mov.b   @er3,r0l
        and.b   #0x7F,r0l
        or.b    r0l,r1l
        mov.w   r1,@d_mask:32
        mov.b   @(3,er3),r0l
        mov.b   r0l,@d_flags:32
        btst    #1,r0l
        beq     9f:16
        mov.b   @d_follow:32,r0h        ; clock out: not while following, nor with IS/ES (the OS sends its own)
        bne     9f:16
        mov.b   @CS:32,r0h
        cmp.b   #3,r0h
        bhs     9f:16
        mov.b   @d_clkout:32,r0h
        bne     9f:16
        mov.b   #1,r0h
        mov.b   r0h,@d_clkout:32
        mov.w   @SONGT:32,r1
        mov.w   r1,@d_lastclk:32
        mov.b   #0xFA,r0l
        jsr     @rt_now:24              ; ahead of anything queued, so no F8 goes before it (review 11)
9:      rts

; ---- incoming FA, FB, FC (parser handlers, r6l = the byte). FA, FB start or resume the demo only in UTILITY
; (Jonno, 24 Dec 2026: a sequencer's Start must not play the demo in normal use) and with clock source A, E or ES
d_fa:
        jsr     @fa_allowed:24
        bne     9f
        mov.w   @f_cnt:32,r0            ; the F8 count when the FA is parsed (review 3)
        mov.w   r0,@f_latch:32
        mov.b   @d_playing:32,r0l
        beq     1f
        mov.b   @d_follow:32,r0l
        beq     9f
        mov.b   #1,r0l
        mov.b   r0l,@req_restart:32
        bra     9f
1:      mov.b   #1,r0l
        mov.b   r0l,@req_play:32
        mov.b   r0l,@latched:32
9:      jmp     @P_LFO:24               ; stock: restart the LFOs
d_fb:
        mov.b   @d_playing:32,r0l
        bne     9f
        jsr     @fa_allowed:24
        bne     9f
        mov.b   #1,r0l
        mov.b   r0l,@req_resume:32
        mov.b   r0l,@latched:32
        mov.w   @f_cnt:32,r0
        mov.w   r0,@f_latch:32
9:      rts
d_fc:
        mov.b   @d_playing:32,r0l
        beq     9f
        mov.b   @d_follow:32,r0l
        beq     9f
        mov.b   #1,r0l
        mov.b   r0l,@req_stop:32
        mov.b   r0l,@by_fc:32
9:      rts
; fa_allowed: Z set if an incoming FA/FB may start the demo: UTILITY mode, clock source A, E or ES
fa_allowed:
        mov.b   @MODE:32,r0l
        cmp.b   #3,r0l
        bne     1f
        mov.b   @CS:32,r0l
        beq     1f
        cmp.b   #2,r0l
        beq     1f
        cmp.b   #4,r0l
1:      rts

; ---- ops 04-08
op_play:                                ; 04: start the demo (from the main loop, any mode); refused while playing
        mov.w   @mon_n:32,r5
        beq     1f
        jmp     @bad_len:24
1:      mov.b   @d_playing:32,r0l
        bne     2f
        mov.b   @MENU:32,r0l
        bne     2f
        mov.b   #1,r0l
        mov.b   r0l,@req_play:32
        mov.b   #0x44,r4l
        jsr     @reply_head:24
        jmp     @reply_end:24
2:      mov.b   #5,r4l
        jmp     @refuse:24

op_stop:                                ; 05: stop it; replies 1 if it was playing, else 0
        mov.w   @mon_n:32,r5
        beq     1f
        jmp     @bad_len:24
1:      sub.b   r0l,r0l                 ; a start not yet taken up is dropped too (review 6)
        mov.b   r0l,@req_play:32
        mov.b   r0l,@req_resume:32
        mov.b   r0l,@latched:32
        mov.b   @d_playing:32,r6l
        beq     2f
        mov.b   #1,r0l
        mov.b   r0l,@req_stop:32
2:      mov.b   #0x45,r4l
        jsr     @reply_head:24
        mov.b   r6l,r0h
        jsr     @SEND:24
        jmp     @reply_end:24

op_keys:                                ; 06: n = 2k bytes, k key event words (state << 8 | code) into the key ring
        mov.w   @mon_n:32,r5
        beq     8f
        cmp.w   #16,r5
        bhi     8f
        btst    #0,r5l
        bne     8f
        shlr.w  r5
        mov.w   r5,r3
        mov.w   @0xA7E8:32,r0           ; free words in the key ring (64, one kept empty): 63 - (w - r) / 2 (review 10)
        mov.w   @0xA7EA:32,r1
        sub.w   r1,r0
        and.w   #0x7E,r0
        shlr.w  r0
        mov.w   #63,r1
        sub.w   r0,r1
        cmp.w   r3,r1
        bhs     2f
        mov.b   #5,r4l
        jmp     @refuse:24
2:      mov.l   #BUF,er2
1:      jsr     @nib2:24
        mov.b   r0h,r6h
        jsr     @nib2:24
        mov.b   r0h,r6l
        jsr     @KEYPUT:24
        dec.w   #1,r3
        bne     1b
        mov.b   #0x46,r4l
        jsr     @reply_head:24
        mov.w   @mon_n:32,r0
        shlr.b  r0l
        mov.b   r0l,r0h
        jsr     @SEND:24
        jmp     @reply_end:24
8:      jmp     @bad_len:24

op_panel:                               ; 07: the display and LED state: 0xFFFD20-39, PBDR, mode bytes; as nibbles
        mov.w   @mon_n:32,r5
        beq     1f
        jmp     @bad_len:24
1:      mov.b   #0x47,r4l
        jsr     @reply_head:24
        mov.l   #0xFFFD20,er4
        mov.b   #26,r5l
2:      mov.b   @er4+,r6l
        jsr     @send_nib:24
        dec.b   r5l
        bne     2b
        mov.b   @0xFFFFD6:32,r6l
        jsr     @send_nib:24
        mov.b   @0xB11A:32,r6l
        jsr     @send_nib:24
        mov.b   @0xB11E:32,r6l
        jsr     @send_nib:24
        mov.b   @0xB120:32,r6l
        jsr     @send_nib:24
        mov.b   @MENU:32,r6l
        jsr     @send_nib:24
        jmp     @reply_end:24

op_knob:                                ; 08: n = 2: slot (0-0x18), value (0-127) into the knob ring
        mov.w   @mon_n:32,r5
        cmp.w   #2,r5
        beq     1f
        jmp     @bad_len:24
1:      mov.l   #BUF,er2
        jsr     @nib2:24
        mov.b   r0h,r1l
        jsr     @nib2:24
        mov.b   r0h,r1h
        cmp.b   #0x18,r1l
        bhi     8f
        cmp.b   #0x7F,r1h
        bhi     8f
        stc     ccr,@-er7
        orc     #0xC0,ccr
        mov.w   @KNOBW:32,r4
        extu.l  er4
        mov.l   #KNOBRING,er5
        add.l   er4,er5
        mov.w   r1,@er5
        inc.w   #2,r4
        and.w   #0x1FE,r4
        mov.w   r4,@KNOBW:32
        ldc     @er7+,ccr
        mov.b   #0x48,r4l
        jsr     @reply_head:24
        jmp     @reply_end:24
8:      jmp     @bad_addr:24

        .ifdef DSPLOAD
; ---- ops 09-0B (OS 3.0.04, UNTESTED: emulated only): the DSP loader and its host-port transfers live in
; dspload.s at 0xE000 (build.py links it there and passes DL_LOAD, DL_WRITE, DL_READ); these decode the request,
; call it and reply. Design: our patch notes (not public), "Loading a DSP program of ours", O1-O3.
op_dsp_load:                            ; 09: address = the blob, n = its length, payload = the nonce (2 bytes)
        mov.b   @d_playing:32,r0l
        beq     1f
        mov.b   #5,r4l
        jmp     @refuse:24
1:      mov.w   @mon_n:32,r1
        beq     8f                      ; no payload came: refused 02
        mov.l   #BUF,er2
        jsr     @nib2:24
        mov.b   r0h,r6h
        jsr     @nib2:24
        mov.b   r0h,r6l                 ; r6 = the nonce
        mov.l   @mon_addr:32,er0
        mov.w   @mon_n:32,r1
        extu.l  er1
        sub.l   er2,er2
        mov.w   r6,r2
        jsr     @DL_LOAD:24             ; er0 = 0, or the refusal code
        mov.b   r0l,r0l
        beq     2f
        mov.b   r0l,r4l
        jmp     @refuse:24
2:      mov.b   #0x49,r4l
        jsr     @reply_head:24
        sub.b   r0h,r0h
        jsr     @SEND:24
        jmp     @reply_end:24
8:      jmp     @bad_len:24

op_dsp_write:                           ; 0A: address = H8 DSP address (bit 15 Y), payload = k words of 3 bytes
        jsr     @dsp_ours:24            ; refused 05 while the demo plays, 09 with no program of ours loaded
        mov.w   @mon_n:32,r5
        cmp.w   #3,r5
        blo     8f
        cmp.w   #126,r5
        bhi     8f
        mov.w   r5,r1
        mov.b   #3,r0l
        divxu.b r0l,r1                  ; r1l = k, r1h = n mod 3
        mov.b   r1h,r1h
        bne     8f
        mov.b   r1l,r6l
        mov.l   #BUF,er2                ; the nibbles become bytes in place (byte i from nibbles 2i, 2i+1)
        mov.l   #BUF,er3
1:      jsr     @nib2:24
        mov.b   r0h,@er3
        inc.l   #1,er3
        dec.w   #1,r5
        bne     1b
        mov.l   @mon_addr:32,er0
        mov.l   #BUF,er1
        sub.l   er2,er2
        mov.b   r6l,r2l
        jsr     @DL_WRITE:24
        mov.b   r0l,r0l
        beq     2f
        mov.b   r0l,r4l
        jmp     @refuse:24
2:      mov.b   #0x4A,r4l
        jsr     @reply_head:24
        mov.b   r6l,r0h
        jsr     @SEND:24
        jmp     @reply_end:24
8:      jmp     @bad_len:24

op_dsp_read:                            ; 0B: address = Y address (0..0x15FF); replies the word as 6 nibbles
        jsr     @dsp_ours:24
        mov.w   @mon_n:32,r5
        beq     1f
        jmp     @bad_len:24
1:      mov.l   @mon_addr:32,er0
        jsr     @DL_READ:24
        mov.l   er0,@mon_args:32
        bpl     2f
        mov.b   r0l,r4l
        jmp     @refuse:24
2:      mov.b   #0x4B,r4l
        jsr     @reply_head:24
        mov.l   @mon_args:32,er4
        mov.w   e4,r0
        mov.b   r0l,r6l
        jsr     @send_nib:24
        mov.b   r4h,r6l
        jsr     @send_nib:24
        mov.b   r4l,r6l
        jsr     @send_nib:24
        jmp     @reply_end:24

op_dsp_stock:                           ; 0C: back to the stock DSP program (dl_stock); no payload
        mov.b   @d_playing:32,r0l
        beq     1f
        mov.b   #5,r4l
        jmp     @refuse:24
1:      mov.w   @mon_n:32,r5
        beq     1f
        jmp     @bad_len:24
1:      jsr     @DL_STOCK:24            ; er0 = 0, or 6 / 7 / 9
        mov.b   r0l,r0l
        beq     2f
        mov.b   r0l,r4l
        jmp     @refuse:24
2:      mov.b   #0x4C,r4l
        jsr     @reply_head:24
        jmp     @reply_end:24

; dsp_ours: ops 0A and 0B only talk to a program of ours (the gate on), and not while the demo plays (a wait of up
; to 50 ms a word would stall it). Returns if so; else refuses and returns from the op itself.
dsp_ours:
        mov.b   @d_playing:32,r0l
        bne     1f
        mov.b   @DL_GATE:32,r0l
        beq     2f
        rts
1:      mov.b   #5,r4l
        bra     3f
2:      mov.b   #9,r4l
3:      mov.l   @er7+,er0               ; drop our return address: refuse returns to the op's caller
        jmp     @refuse:24
        .endif

; nib2: er2 -> two nibbles; r0h = the byte, er2 advanced
nib2:
        mov.b   @er2+,r0h
        and.b   #0x0F,r0h
        shll.b  r0h
        shll.b  r0h
        shll.b  r0h
        shll.b  r0h
        mov.b   @er2+,r0l
        and.b   #0x0F,r0l
        or.b    r0l,r0h
        rts
; send_nib: r6l as two nibbles, high first
send_nib:
        mov.b   r6l,r0h
        shlr.b  r0h
        shlr.b  r0h
        shlr.b  r0h
        shlr.b  r0h
        jsr     @SEND:24
        mov.b   r6l,r0h
        and.b   #0x0F,r0h
        jsr     @SEND:24
        rts

d_tag:  .byte   0x00, 0x20, 0x29, 0x4A, 0x01
        .align  2
d_mask:     .word 0x0200       ; channel 10, as 3.0.02, until d_start or a settings meta sets it
d_lastclk:  .word 0
f_cnt:      .word 0
f_c0:       .word 0
f_latch:    .word 0
f_seen:     .word 0
r_n:        .word 0
f_ms:       .long 0
f_seenms:   .long 0
in_since:   .long 0
r_er4:      .long 0
r_due:      .long 0
r_now:      .long 0
d_playing:  .byte 0
d_flags:    .byte 0
d_follow:   .byte 0
d_clkout:   .byte 0
d_busy:     .byte 0
req_play:   .byte 0
req_stop:   .byte 0
req_resume: .byte 0
req_restart: .byte 0
resuming:   .byte 0
by_fc:      .byte 0
stop_fc:    .byte 0
latched:    .byte 0
r_valid:    .byte 0
in_need:    .byte 0
in_sysex:   .byte 0
in_rs:      .byte 0
        .endif

        .align  2
mon_addr:  .long 0
mon_args:  .long 0
mon_arg1:  .long 0
mon_arg2:  .long 0
mon_n:     .word 0
mon_op:    .byte 0
mon_phase: .byte 0

        .ifdef DSPLOAD2
; ---- ops 0D and 0E (OS 3.0.05, UNTESTED: emulated only), at OPS5 = 0xDE00
        .section .ops5,"ax"
; x_load, x_stock: ops 09 and 0C come here first. A gate 0E opened is closed (the gate on, g_open 0) before them, so
; afterwards the state is always one of: our program with the stock senders off, or the stock program; and 0C works
; with the gate open (else dl_stock would take the open gate for the stock program and refuse 09)
x_load:
        bsr     unopen
        jmp     @op_dsp_load:24
x_stock:
        bsr     unopen
        jmp     @op_dsp_stock:24
unopen:
        mov.b   @g_open:32,r0l
        beq     1f
        mov.b   #1,r0l
        mov.b   r0l,@DL_GATE:32
        sub.b   r0l,r0l
        mov.b   r0l,@g_open:32
1:      rts

op_ext:
        mov.b   @mon_op:32,r0l
        cmp.b   #0x0D,r0l
        beq     op_stage
        cmp.b   #0x0E,r0l
        beq     op_gate
        mov.b   #1,r4l
        jmp     @refuse:24

; 0D: the payload into the staging RAM at the address, only within 0xB400..OPS5; replies the sum of the bytes
op_stage:
        mov.w   @mon_n:32,r5
        beq     8f
        cmp.w   #128,r5
        bhi     8f
        mov.l   @mon_addr:32,er3
        cmp.l   #0xB400,er3
        blo     9f
        mov.l   er3,er0
        extu.l  er5
        add.l   er5,er0                 ; the end, exclusive
        cmp.l   #OPS5,er0
        bhi     9f
        mov.l   #BUF,er2
        sub.b   r6l,r6l
1:      jsr     @nib2:24
        mov.b   r0h,@er3
        add.b   r0h,r6l
        inc.l   #1,er3
        dec.w   #1,r5
        bne     1b
        mov.b   #0x4D,r4l
        jsr     @reply_head:24
        mov.b   r6l,r0h
        and.b   #0x7F,r0h
        jsr     @SEND:24
        jmp     @reply_end:24
8:      jmp     @bad_len:24
9:      jmp     @bad_addr:24

; 0E: address 1 opens the gate (from our program with the gate on), address 0 closes it (after 0E opened it)
op_gate:
        mov.w   @mon_n:32,r5
        bne     8b
        mov.b   @d_playing:32,r0l
        beq     1f
        mov.b   #5,r4l
        jmp     @refuse:24
1:      mov.l   @mon_addr:32,er3
        cmp.l   #1,er3
        bhi     9b
        beq     3f
        mov.b   @g_open:32,r0l          ; close: only a gate 0E opened
        beq     7f
        bsr     unopen:16               ; the stock senders return at once again (out of 8-bit reach)
        bra     5f
3:      mov.b   @DL_GATE:32,r0l         ; open: only from our program with the gate on
        beq     7f
        mov.l   #0x802B,er0             ; Y:0x2B = 3: "a program load is done", so the stock code sends its effects
        mov.l   #g_three,er1
        sub.l   er2,er2
        mov.b   #1,r2l
        jsr     @DL_WRITE:24            ; with dspload's timeouts; refused 07 if the DSP does not answer
        mov.b   r0l,r0l
        beq     4f
        mov.b   r0l,r4l
        jmp     @refuse:24
4:      mov.b   #1,r0l
        mov.b   r0l,@g_open:32
        sub.b   r0l,r0l
        mov.b   r0l,@DL_GATE:32         ; the stock code now drives our program
5:      mov.b   #0x4E,r4l
        jsr     @reply_head:24
        jmp     @reply_end:24
7:      mov.b   #9,r4l
        jmp     @refuse:24
g_three: .byte  0, 0, 3
g_open:  .byte  0
        .endif
