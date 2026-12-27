; A-Station: load a DSP56362 program of ours from H8 RAM, and gate the stock host-port senders off while it runs.
; H8/300H, advanced mode. Linked at 0xE000 (astation_dsp.STUBS) by build.py, for two uses with the same bytes:
;   - OS 3.0.04 (UNTESTED, never flashed): in the image; build.py points the four gate entries here and mon.s's
;     ops 09/0A/0B call dl_load/dl_write/dl_read;
;   - the RAM-only first try on 3.0.03 (our trial script, a dry run; not public): poked to 0xE000, dl_install run with monitor
;     op 03 (call) to point the gate entries here, then dl_load run with op 03.
; dl_stock (op 0C, back to the stock program) is in a section of its own, .stock, linked at STOCK_AT above the
; monitor, so the .text above stays byte for byte what the RAM-only trial poked on 26 Dec 2026 (build.py checks its
; sha256) and the second RAM-only trial (its stock run) pokes only dl_stock.
; Design: our patch notes (not public), "Loading a DSP program of ours" (L1-L6, H1-H4, C1-C6, B1-B5, O1-O3).
; Spec of every check and of every bus access: astation_dsp.py, here in firmware/ (parse_blob, blob_script,
; h8_writes). Emulated only (in our own tests, not public); nothing here has run on the unit.
;
; Every wait of ours has two limits: TIMEOUT ms by the 1 kHz counter MSCNT, and 65,536 polls (if that counter
; stands still, for instance with interrupts masked); the wait for the program's init (HF3 dropping) READY_TIMEOUT
; ms and READY_ROUNDS x 65,536 polls. The stock waits have none (our notes, "No timeouts"). After any
; timeout the gate is on, the stock cache is forgotten and dl_dead is set: dl_write and dl_read then refuse 7 at
; once (the DSP may still hold a late word or HF3), until dl_load resets the DSP again.
;
; The host-port layout, the regions, the limits and the gate's resume addresses are not defined here: build.py
; passes them by --defsym from astation_dsp.py and its own GATES table, so the H8 code and the
; spec (parse_blob, h8_writes) can't drift apart: HOST ICR ISR TXH TXM TXL PBDR SHADOW STAGE STAGE_END HEAD XY_LIM
; MAX_RUN TIMEOUT READY_TIMEOUT READY_ROUNDS DLY_PASSES DLY_COUNT H1_AT..H4_AT H1_RES..H4_RES DL_STACK; for dl_stock
; BOOT_AT BOOT_WORDS EXP_AT STOCK_LEN STOCK_CRC EXP_ADDR EXP_WORDS RECIP_ADDR RECIP_WORDS, the stock entries S_* and
; the stock bytes A_* (build.py STOCK_CALLS, STOCK_DATA, each checked against the stock image).
;
; The stack: the OS's stack is on-chip RAM 0xFFFF10 down to 0xFFFE86 (0xFFFE80-0xFFFE85 are variables), 138 bytes,
; with about 70 left when the monitor's op runs (our patch notes, not public, L7). So dl_load, dl_write, dl_read and
; dl_install move to a stack of their own at once (ENTER: the caller's er7 kept in dl_sp, er7 = DL_STACK, the top of
; 0xE000-0xE7FF; build.py keeps 256 bytes below it free of code), and dl_out moves back: on the OS's stack they cost
; only the call's 4 bytes. Interrupts taken meanwhile push onto ours, which is sized for that.

        .h8300h
        .section .text

        .macro  ENTER                   ; our own stack, then er1-er6 on it; dl_out restores them and the caller's er7
        mov.l   er7,@dl_sp:32
        mov.l   #DL_STACK,er7
        mov.l   er1,@-er7
        mov.l   er2,@-er7
        mov.l   er3,@-er7
        mov.l   er4,@-er7
        mov.l   er5,@-er7
        mov.l   er6,@-er7
        .endm

CACHE   = 0xAC52        ; the stock senders' cached next DSP address (0xFFFF = none)
MSCNT   = 0xFFFD20      ; ms counter (long), the 1 kHz interrupt
; ISR bits: 0 RXDF, 1 TXDE, 2 TRDY, 4 HF3; ICR bit 3 = HF0. PBDR bit 7 = the DSP's reset (RP4, inferred wiring);
; SHADOW is the OS's copy of port B, which the 1 kHz interrupt copies into PBDR at times.

        .global dl_h1, dl_h2, dl_h3, dl_h4
        .global dl_h1_disp, dl_h2_disp, dl_h3_disp, dl_h4_disp
        .global dl_load, dl_write, dl_read, dl_install, dl_gate, dl_dead

; ---- the gate (H1-H4). Each entry's first 4 bytes are `jmp @dl_hN:24`. With dl_gate clear the stub runs the
; whole displaced instruction (its copy here is checked against the stock bytes by build.py) and resumes after it;
; flags and registers are as stock (the flag is read into a register the displaced instruction overwrites, and mov
; leaves the carry alone). With dl_gate set the sender returns at once, with the registers its callers see from a
; stock call (er5 = HOST, r0 = e1 and r4 + 1 for a write; the read word r4:r0l = 0) and without touching the cache.

dl_h1:  mov.b   @dl_gate:32,r5l         ; er5 is overwritten by the displaced instruction
        bne     1f
dl_h1_disp:
        mov.l   #HOST,er5
        jmp     @H1_RES:24
1:      mov.l   #HOST,er5
        mov.w   e1,r0
        inc.w   #1,r4
        rts

dl_h2:  mov.b   @dl_gate:32,r0l         ; r0l is overwritten by the displaced instruction
        bne     1f
dl_h2_disp:
        mov.b   @(ISR:32,er5),r0l
        jmp     @H2_RES:24
1:      mov.w   e1,r0
        rts

dl_h3:  mov.b   @dl_gate:32,r0l         ; r0l only: 0x190C keeps r0h, and so does this
        bne     1f
dl_h3_disp:
        mov.b   @(ISR:32,er5),r0l
        jmp     @H3_RES:24
1:      sub.b   r0l,r0l
        rts

dl_h4:  mov.b   @dl_gate:32,r5l
        bne     1f
dl_h4_disp:
        mov.l   #HOST,er5
        jmp     @H4_RES:24
1:      mov.l   #HOST,er5
        sub.w   r4,r4
        sub.b   r0l,r0l
        rts

; ---- dl_load (op 09): er0 = the blob's address, er1 = n (its length), r2 = the nonce. Returns er0 = 0 (loaded)
; or a refusal code: 3 address (also an address so high that address + n wraps past 2^32), 2 length, 6 blob refused (any check of parse_blob), 8 a blob an earlier load used
; (that load ran: the gate is on), 7 the DSP did not answer (the gate stays on, so no stock sender can hang on it:
; power cycle, or load again). Every check (2, 3, 6, 8) comes before anything is changed;
; then the magic is cleared (the same blob is never loaded twice), the gate set, the DSP reset and loaded.
; Keeps er1-er6.
dl_load:
        ENTER
        jsr     @limits:24
        mov.l   er0,er6
        btst    #0,r6l                  ; 03: even, inside STAGE..STAGE_END
        bne     r_addr:16
        cmp.l   #STAGE,er6
        blo     r_addr:16
        cmp.l   #STAGE_END,er6          ; before the sum: er6 + er1 must not wrap
        bhs     r_addr:16
        cmp.l   #STAGE_END-STAGE,er1
        bhi     r_addr:16
        mov.l   er6,er5
        add.l   er1,er5                 ; one past the blob
        cmp.l   #STAGE_END,er5
        bhi     r_addr:16
        btst    #0,r1l                  ; 02: even, at least the header and the CRC
        bne     r_len:16
        cmp.l   #HEAD+2,er1
        blo     r_len:16
        subs    #2,er5                  ; the CRC's address: the end of everything walked
        mov.l   er5,@dl_end:32
        ; 08: a blob a load has already used (its magic cleared): something ran, so not "refused, nothing changed"
        mov.b   @er6,r0l
        bne     1f
        mov.b   @(1,er6),r0l
        cmp.b   #'L',r0l
        bne     r_blob:16
        mov.b   @(2,er6),r0l
        cmp.b   #2,r0l
        bne     r_blob:16
        bra     r_used:16
        ; 06: the header
1:      cmp.b   #'D',r0l
        bne     r_blob:16
        mov.b   @(1,er6),r0l
        cmp.b   #'L',r0l
        bne     r_blob:16
        mov.b   @(2,er6),r0l
        cmp.b   #2,r0l
        bne     r_blob:16
        mov.b   @(3,er6),r0l            ; flags: bit 0 only
        and.b   #0xFE,r0l
        bne     r_blob:16
        mov.w   @(4,er6),r0             ; total = n
        cmp.w   r1,r0
        bne     r_blob:16
        mov.w   @(8,er6),r0             ; nonce = the request's
        cmp.w   r2,r0
        bne     r_blob:16
        ; the CRC-16/CCITT-FALSE of the n - 2 bytes before it
        mov.l   er6,er4
        mov.w   r1,r5
        dec.w   #2,r5
        mov.w   #0xFFFF,r3
1:      mov.b   @er4+,r0l
        xor.b   r0l,r3h
        mov.b   #8,r0h
2:      shll.w  r3
        bcc     3f
        xor.w   #0x1021,r3
3:      dec.b   r0h
        bne     2b
        dec.w   #1,r5
        bne     1b
        mov.w   @er4,r0
        cmp.w   r3,r0
        bne     r_blob:16
        ; the bootstrap stream: count and load (6 bytes), then count words; load 0, count 0x40..0xC00 (C1)
        mov.l   @dl_end:32,er5
        mov.l   er6,er4
        add.l   #HEAD,er4
        mov.l   er4,er0
        add.l   #6,er0
        cmp.l   er5,er0
        bhi     r_blob:16
        jsr     @get24:24
        mov.l   er0,er3                 ; count
        jsr     @get24:24
        mov.l   er0,er0                 ; load
        bne     r_blob:16
        cmp.l   #0x40,er3
        blo     r_blob:16
        cmp.l   #0xC00,er3
        bhi     r_blob:16
        mov.w   r3,r0
        inc.w   #2,r0
        mov.w   r0,@dl_nw:32            ; words streamed: count, load, program
        mov.l   er3,er0
        add.l   er3,er0
        add.l   er3,er0
        add.l   er0,er4
        cmp.l   er5,er4
        bhi     r_blob:16
        jsr     @pad:24
        bcs     r_blob:16
        ; the tables: their count must fit in the bytes left (6 bytes each at least)
        mov.l   er4,@dl_tab:32
        mov.w   @(6,er6),r3
        mov.w   r3,@dl_ntab:32
        mov.w   r3,r0
        mov.w   #6,r1
        mulxu.w r1,er0
        mov.l   er5,er2
        sub.l   er4,er2
        cmp.l   er2,er0
        bhi     r_blob:16
        mov.w   #XY_LIM,r1
        mov.b   @(3,er6),r0l
        beq     1f
        mov.w   #0x8000,r1
1:      mov.w   r1,@dl_lim:32
        mov.w   r3,r3
        beq     5f
4:      mov.l   er4,er0                 ; each: address, n (1..1000, address + n inside the limit), n words, pad
        add.l   #4,er0
        cmp.l   er5,er0
        bhi     r_blob:16
        mov.w   @er4+,r0
        mov.w   @er4+,r2
        beq     r_blob:16
        cmp.w   #MAX_RUN,r2
        bhi     r_blob:16
        and.w   #0x7FFF,r0
        add.w   r2,r0
        mov.w   @dl_lim:32,r1
        cmp.w   r1,r0
        bhi     r_blob:16
        extu.l  er2
        mov.l   er2,er0
        add.l   er2,er0
        add.l   er2,er0
        add.l   er0,er4
        cmp.l   er5,er4
        bhi     r_blob:16
        jsr     @pad:24
        bcs     r_blob:16
        dec.w   #1,r3
        bne     4b
5:      cmp.l   er5,er4                 ; nothing left over before the CRC
        bne     r_blob:16

        ; all checks passed: nothing has been changed until here
        sub.b   r0l,r0l
        mov.b   r0l,@er6                ; the magic: this blob is never loaded again
        mov.b   #1,r0l
        mov.b   r0l,@dl_gate:32         ; the stock senders return at once from now on
        ; the reset: the shadow first, then PBDR (an interrupt copy between them leaves bit 7 low), each one
        ; instruction; the rising edge in the same order, so the shadow is never low while PBDR is high
        mov.l   #SHADOW,er0
        bclr    #7,@er0
        bclr    #7,@PBDR:8
        jsr     @delay:24
        mov.l   #SHADOW,er0
        bset    #7,@er0
        bset    #7,@PBDR:8
        jsr     @delay:24
        sub.b   r0l,r0l
        mov.b   r0l,@dl_dead:32         ; a fresh DSP: nothing of an earlier timeout is left in it
        ; the host bootstrap, straight from the blob
        mov.l   #HOST,er5
        mov.l   er6,er4
        add.l   #HEAD,er4
        mov.w   @dl_nw:32,r3
1:      jsr     @w_txde:24
        bcs     r_dsp:16
        jsr     @put24:24
        dec.w   #1,r3
        bne     1b
        jsr     @delay:24               ; 0x1874's delay, then wait for HF3 to drop (the program's init is done)
        mov.w   #READY_TIMEOUT,r0
        mov.w   r0,@dl_tmo:32
        mov.w   #READY_ROUNDS,r0
        mov.w   r0,@dl_rounds:32
        mov.w   #0x0010,r1
        jsr     @wait:24
        bcs     r_dsp:16
        jsr     @limits:24
        ; each table by the handshake (always re-addressed), then its words
        mov.l   @dl_tab:32,er4
        mov.w   @dl_ntab:32,r3
        beq     6f
2:      mov.w   @er4+,r2
        sub.w   e2,e2
        jsr     @hs:24
        bcs     r_dsp:16
        mov.w   @er4+,r2
3:      jsr     @w_txde:24
        bcs     r_dsp:16
        jsr     @put24:24
        dec.w   #1,r2
        bne     3b
        btst    #0,r4l                  ; the pad byte, checked zero above
        beq     4f
        inc.l   #1,er4
4:      dec.w   #1,r3
        bne     2b
6:      jsr     @forget:24
        sub.l   er0,er0
        jmp     @dl_out:24

r_len:  mov.l   #2,er0
        jmp     @dl_out:24
r_addr: mov.l   #3,er0
        jmp     @dl_out:24
r_blob: mov.l   #6,er0
        jmp     @dl_out:24
r_used: mov.l   #8,er0
        jmp     @dl_out:24
r_dsp:  jsr     @dead:24
        mov.l   #7,er0
        jmp     @dl_out:24

; ---- dl_write (op 0A): er0 = H8 DSP address (bit 15 = Y), er1 -> k words of 3 bytes, er2 = k (1..1000).
; Returns er0 = 0, or 2 (k), 3 (address + k past X/Y 0x15FF), 7 (no answer, now or at an earlier timeout).
; Keeps er1-er6.
dl_write:
        ENTER
        jsr     @limits:24
        mov.b   @dl_dead:32,r3l
        bne     r_dsp
        mov.l   er2,er3
        beq     r_len
        cmp.l   #MAX_RUN,er3
        bhi     r_len
        cmp.l   #0xFFFF,er0
        bhi     r_addr
        mov.w   r0,r2
        and.w   #0x7FFF,r0
        add.w   r3,r0
        cmp.w   #XY_LIM,r0
        bhi     r_addr
        mov.l   #HOST,er5
        mov.l   er1,er4
        sub.w   e2,e2
        jsr     @hs:24
        bcs     r_dsp
1:      jsr     @w_txde:24
        bcs     r_dsp
        jsr     @put24:24
        dec.w   #1,r3
        bne     1b
        jsr     @forget:24
        sub.l   er0,er0
        jmp     @dl_out:24

; ---- dl_read (op 0B): er0 = Y address (0..0x15FF). The stock read-back (0x1A60's steps) with timeouts.
; Returns er0 = the word (24 bits), or 0x80000000 | code: 3 address, 7 no answer. Keeps er1-er6.
dl_read:
        ENTER
        jsr     @limits:24
        mov.b   @dl_dead:32,r3l
        bne     2f
        cmp.l   #XY_LIM-1,er0
        bhi     1f
        mov.l   #HOST,er5
        mov.w   r0,r2
        or.w    #0x8000,r2              ; Y
        mov.w   #0x0080,e2              ; the read-back flag in the top byte
        jsr     @hs:24
        bcs     2f
        mov.w   #0x0101,r1              ; RXDF
        jsr     @wait:24
        bcs     2f
        sub.w   r0,r0
        mov.b   @(TXH:16,er5),r0l
        mov.w   r0,e0
        mov.b   @(TXM:16,er5),r0h
        mov.b   @(TXL:16,er5),r0l
        jsr     @forget:24
        jmp     @dl_out:24
1:      mov.l   #0x80000003,er0
        jmp     @dl_out:24
2:      jsr     @dead:24
        mov.l   #0x80000007,er0
        jmp     @dl_out:24

; ---- dl_install (the RAM trial on 3.0.03: op 03 with no arguments, once dspload has been peeked back): points the
; four gate entries at the stubs. First every displaced byte at every entry is compared with the stub's own copy
; (build.py checks that copy against the stock bytes and the 3.0.03 image); one byte off anywhere and nothing is
; written: er0 = N, the entry (1..4, in the order of `gates`). Then each entry's `jmp @dl_hN:24` is written from
; the table with one mov.l (so no interrupt can run half of it; dl_gate is 0, so the stubs behave as stock) and all
; four are read back: er0 = 0, or 0x10 + N for the first that reads back wrong. On 3.0.04, whose entries build.py
; has patched already, it refuses 1. Keeps er1-er6.
dl_install:
        ENTER
        mov.l   #gates,er6
        mov.b   #1,r3l                  ; the entry's number
        mov.b   #4,r3h
1:      mov.l   @er6,er4                ; the entry
        mov.l   @(4,er6),er5            ; the stub's copy of its displaced bytes
        mov.w   @(12,er6),r2            ; how many
2:      mov.b   @er4+,r0l
        mov.b   @er5+,r1l
        cmp.b   r1l,r0l
        bne     8f
        dec.w   #1,r2
        bne     2b
        add.l   #GATE_LEN,er6
        inc.b   r3l
        dec.b   r3h
        bne     1b
        mov.l   #gates,er6              ; all as stock: write the four jumps
        mov.b   #4,r3h
3:      bsr     gate_jmp
        mov.l   er0,@er4
        add.l   #GATE_LEN,er6
        dec.b   r3h
        bne     3b
        mov.l   #gates,er6              ; and read them back
        mov.b   #1,r3l
        mov.b   #4,r3h
4:      bsr     gate_jmp
        mov.l   @er4,er1
        cmp.l   er0,er1
        bne     9f
        add.l   #GATE_LEN,er6
        inc.b   r3l
        dec.b   r3h
        bne     4b
        sub.l   er0,er0
        jmp     @dl_out:24
8:      sub.l   er0,er0
        mov.b   r3l,r0l
        jmp     @dl_out:24
9:      sub.l   er0,er0
        mov.b   r3l,r0l
        add.b   #0x10,r0l
        jmp     @dl_out:24

; gate_jmp: er6 -> a gates row; er4 = its entry, er0 = the long `jmp @stub:24` (5A and the stub's 24 bits)
gate_jmp:
        mov.l   @er6,er4
        mov.l   @(8,er6),er0
        mov.w   e0,r1
        mov.b   #0x5A,r1h
        mov.w   r1,e0
        rts

; ---- helpers (er5 = HOST where they touch the port)

; hs: the address handshake, 0x190C's steps with timeouts: TRDY, HF0 up, HF3 set, HF0 down, the word er2 (e2 low
; byte on top: 0x80 asks for a read-back), then HF3 clear (not for a read-back: it waits for its word instead).
; Carry set = timeout (HF0 is dropped again first). Keeps all but r0, r1.
hs:     mov.w   #0x0404,r1
        bsr     wait
        bcs     9f
        mov.b   #0x08,r0l
        mov.b   r0l,@(ICR:16,er5)
        mov.w   #0x1010,r1
        bsr     wait
        bcs     8f
        sub.b   r0l,r0l
        mov.b   r0l,@(ICR:16,er5)
        mov.w   e2,r0
        mov.b   r0l,@(TXH:16,er5)
        mov.b   r2h,@(TXM:16,er5)
        mov.b   r2l,@(TXL:16,er5)
        mov.w   e2,r0
        bne     7f
        mov.w   #0x0010,r1
        bsr     wait
9:      rts
7:      andc    #0xFE,ccr
        rts
8:      sub.b   r0l,r0l
        mov.b   r0l,@(ICR:16,er5)
        orc     #0x01,ccr
        rts

w_txde: mov.w   #0x0202,r1
        ; fall through
; wait: until (ISR & r1l) == r1h, at most dl_tmo ms (MSCNT) and at most dl_rounds x 65,536 polls. Carry clear =
; done, set = timeout. Keeps all but r0.
wait:   mov.l   er2,@-er7
        mov.l   er3,@-er7
        mov.l   er4,@-er7
        mov.l   @MSCNT:32,er3
        mov.w   @dl_tmo:32,r4
        extu.l  er4
        mov.w   @dl_rounds:32,r2
        mov.w   r2,e2
        sub.w   r2,r2
1:      mov.b   @(ISR:16,er5),r0l
        and.b   r1l,r0l
        cmp.b   r1h,r0l
        beq     2f
        mov.l   @MSCNT:32,er0
        sub.l   er3,er0
        cmp.l   er4,er0
        bhs     3f
        dec.w   #1,r2
        bne     1b
        dec.w   #1,e2
        bne     1b
3:      mov.l   @er7+,er4
        mov.l   @er7+,er3
        mov.l   @er7+,er2
        orc     #0x01,ccr
        rts
2:      mov.l   @er7+,er4
        mov.l   @er7+,er3
        mov.l   @er7+,er2
        andc    #0xFE,ccr
        rts

; limits: each wait's limits back to TIMEOUT ms and one round of 65,536 polls. Keeps all.
limits: mov.w   r0,@-er7
        mov.w   #TIMEOUT,r0
        mov.w   r0,@dl_tmo:32
        mov.w   #1,r0
        mov.w   r0,@dl_rounds:32
        mov.w   @er7+,r0
        rts

; dead: after a timeout. The gate on (no stock sender may wait on this DSP), the cache forgotten, and dl_dead set,
; so dl_write and dl_read refuse until dl_load resets the DSP. Keeps all but r0l.
dead:   mov.b   #1,r0l
        mov.b   r0l,@dl_gate:32
        mov.b   r0l,@dl_dead:32
        jmp     @forget:24

; put24: three bytes from er4 (advanced) to TXH, TXM, TXL: the DSP takes the word on the last
put24:  mov.b   @er4+,r0l
        mov.b   r0l,@(TXH:16,er5)
        mov.b   @er4+,r0l
        mov.b   r0l,@(TXM:16,er5)
        mov.b   @er4+,r0l
        mov.b   r0l,@(TXL:16,er5)
        rts

; get24: er0 = the 24-bit big-endian word at er4, er4 advanced by 3
get24:  sub.w   r0,r0
        mov.b   @er4+,r0l
        mov.w   r0,e0
        mov.b   @er4+,r0h
        mov.b   @er4+,r0l
        rts

; pad: at an odd er4 the next byte must be inside the walk (below er5) and zero; er4 past it. Carry set = bad.
pad:    btst    #0,r4l
        beq     1f
        cmp.l   er5,er4
        bhs     2f
        mov.b   @er4,r0l
        bne     2f
        inc.l   #1,er4
1:      andc    #0xFE,ccr
        rts
2:      orc     #0x01,ccr
        rts

; delay: the stock one (0xCBA, 0x1874): 10 passes of a 0xA67-count dec/bne loop. Keeps all but ccr.
delay:  mov.w   r0,@-er7
        mov.w   r1,@-er7
        mov.w   #DLY_PASSES,r1
1:      mov.w   #DLY_COUNT,r0
2:      dec.w   #1,r0
        bne     2b
        dec.w   #1,r1
        bne     1b
        mov.w   @er7+,r1
        mov.w   @er7+,r0
        rts

; forget: the stock senders' address cache no longer holds what the DSP has (0x19A6's effect, without its er5)
forget: mov.w   r0,@-er7
        mov.w   #0xFFFF,r0
        mov.w   r0,@CACHE:32
        mov.w   @er7+,r0
        rts

; the common exit of dl_load, dl_write, dl_read and dl_install: er1-er6 back as ENTER pushed them, the caller's
; stack back, er0 = the result
dl_out: mov.l   @er7+,er6
        mov.l   @er7+,er5
        mov.l   @er7+,er4
        mov.l   @er7+,er3
        mov.l   @er7+,er2
        mov.l   @er7+,er1
        mov.l   @dl_sp:32,er7
        rts

; the gate entries for dl_install: entry, the stub's copy of the displaced bytes, the stub, how many bytes
GATE_LEN = 14
        .align  2
gates:  .long   H1_AT, dl_h1_disp, dl_h1
        .word   H1_RES - H1_AT
        .long   H2_AT, dl_h2_disp, dl_h2
        .word   H2_RES - H2_AT
        .long   H3_AT, dl_h3_disp, dl_h3
        .word   H3_RES - H3_AT
        .long   H4_AT, dl_h4_disp, dl_h4
        .word   H4_RES - H4_AT

        .align  2
dl_end:  .long  0               ; the CRC's address: where the walk must end
dl_tab:  .long  0               ; the first table header
dl_nw:   .word  0               ; bootstrap words: count + 2
dl_ntab: .word  0
dl_lim:  .word  0               ; XY_LIM, or 0x8000 with flags bit 0
dl_tmo:  .word  0               ; this wait's limit in ms (limits sets TIMEOUT)
dl_rounds: .word 0              ; and in rounds of 65,536 polls
dl_sp:   .long  0               ; the caller's er7 while we run on our own stack
dl_gate: .byte  0               ; 0: the stock senders run; 1: they return at once (set by dl_load and on a timeout)
dl_dead: .byte  0               ; 1: a wait timed out since the last reset of the DSP
        .align  2

; ---- dl_stock (op 0C; on 3.0.03 op 03 with no arguments): back to the stock DSP program without a power cycle.
; Its own section, linked at STOCK_AT (astation_dsp.STOCK_AT, above the monitor; build.py), so the bytes above (the
; .text at 0xE000) stay those the RAM-only trial poked on 26 Dec 2026, and on the unit only this section is new.
; It uses dspload's helpers, flags and stack where they are, and nothing else of ours: not the blob, not any table we
; staged. The stock program and its exponential table come from the OS's own copy (image 0x7952-0x9C55, the bytes
; 0x1854 sends at boot, in RAM at the same address), checked by CRC first; the 1/n table is computed, as 0x4F26 does.
;   1. refuse 9 with the gate off (the stock program runs: nothing to undo), 6 when the OS's copy of the stock
;      program or table has not the stock CRC (STOCK_CRC); nothing is changed before either
;   2. the gate stays on; the reset, the bootstrap, the delay and the wait for HF3, the exponential table to Y:0x200,
;      the 1/n table to Y:0x400 (1,024 words after one address, as the stock boot sends it): every wait with
;      dspload's timeouts. The bus accesses are h8_writes(stock_boot(image)), the stock boot's DSP part
;   3. a read-back of Y:0x200 must give the table's first word: the stock program is up and answering
;   4. then the cache forgotten, the gate off, and the stock code that follows 0x1854 at boot: 0x4EF6 (the rest of
;      0x4EF4: the H8's voice table as at boot, Y:0x2D), master volume from the knob (0x336E-0x3378: 0x6EE, 0x3572,
;      X:0x13), the current program from the edit buffer 0xA280 (0x41D8 without its copy from flash, so unsaved
;      edits stay: 0x4228, 0x75D4, 0x69FA; Y:0x2B = 1, after which the main loop's 0x7706 sends the effects once
;      the DSP answers 3, as after every program load); and what a stock boot never sends because it is 0 then,
;      sent only when not 0: Y:0x2C (0x7750, the setting at 0xA321) and X:0x14-0x16 (0x5220, the part's
;      controllers at 0xA664/0xA665/0xA667, after 0x6C18 has copied the part there). These stock calls wait as the
;      stock code does (no timeouts): step 3 has just shown the program answers the handshake.
; Returns er0 = 0 (the stock program runs, the gate is off), 6, 9 (nothing changed), or 7: a wait timed out or the
; read-back was wrong; the gate stays on and dl_dead is set (power cycle, or dl_stock or dl_load again). Keeps er1-er6.
        .section .stock,"ax"
        .global dl_stock
dl_stock:
        ENTER
        jsr     @limits:24
        mov.b   @dl_gate:32,r0l
        bne     1f
        mov.l   #9,er0
        jmp     @dl_out:24
1:      mov.l   #BOOT_AT,er4            ; the CRC-16/CCITT-FALSE of the OS's copy, as dl_load's of a blob
        mov.w   #STOCK_LEN,r5
        mov.w   #0xFFFF,r3
2:      mov.b   @er4+,r0l
        xor.b   r0l,r3h
        mov.b   #8,r0h
3:      shll.w  r3
        bcc     4f
        xor.w   #0x1021,r3
4:      dec.b   r0h
        bne     3b
        dec.w   #1,r5
        bne     2b
        cmp.w   #STOCK_CRC,r3
        beq     5f
        mov.l   #6,er0
        jmp     @dl_out:24
        ; the reset, as dl_load's (the shadow first on the way down and on the way up)
5:      mov.l   #SHADOW,er0
        bclr    #7,@er0
        bclr    #7,@PBDR:8
        jsr     @delay:24
        mov.l   #SHADOW,er0
        bset    #7,@er0
        bset    #7,@PBDR:8
        jsr     @delay:24
        sub.b   r0l,r0l
        mov.b   r0l,@dl_dead:32
        mov.l   #HOST,er5
        mov.l   #BOOT_AT,er4            ; count, load, program: straight from the OS's copy
        mov.w   #BOOT_WORDS,r3
        bsr     s_words
        bcs     s_dsp
        jsr     @delay:24               ; 0x1874's delay, then HF3 down (the program's init is done)
        mov.w   #READY_TIMEOUT,r0
        mov.w   r0,@dl_tmo:32
        mov.w   #READY_ROUNDS,r0
        mov.w   r0,@dl_rounds:32
        mov.w   #0x0010,r1
        jsr     @wait:24
        bcs     s_dsp
        jsr     @limits:24
        mov.w   #EXP_ADDR,r2            ; the exponential table follows the program in the image: er4 is at it
        sub.w   e2,e2
        jsr     @hs:24
        bcs     s_dsp
        mov.w   #EXP_WORDS,r3
        bsr     s_words
        bcs     s_dsp
        mov.w   #RECIP_ADDR,r2          ; the 1/n table: 0x7FFFFF, then (0x8000 / n) << 8 for n = 2..RECIP_WORDS
        sub.w   e2,e2
        jsr     @hs:24
        bcs     s_dsp
        jsr     @w_txde:24
        bcs     s_dsp
        mov.b   #0x7F,r0l
        mov.b   r0l,@(TXH:16,er5)
        mov.b   #0xFF,r0l
        mov.b   r0l,@(TXM:16,er5)
        mov.b   r0l,@(TXL:16,er5)
        mov.w   #2,r4
        bra     6f
        ; (here, in the middle, so every branch to them is 8-bit: the section must end by STOCK_END)
s_dsp:  jsr     @dead:24
        mov.l   #7,er0
        jmp     @dl_out:24
; s_words: r3 words of 3 bytes from er4 (advanced), each when the transmitter is empty. Carry set = timeout.
s_words:
1:      jsr     @w_txde:24
        bcs     2f
        jsr     @put24:24
        dec.w   #1,r3
        bne     1b
        andc    #0xFE,ccr
2:      rts
6:      jsr     @w_txde:24
        bcs     s_dsp
        mov.l   #0x8000,er1
        divxu.w r4,er1
        mov.b   r1h,@(TXH:16,er5)
        mov.b   r1l,@(TXM:16,er5)
        sub.b   r0l,r0l
        mov.b   r0l,@(TXL:16,er5)
        inc.w   #1,r4
        cmp.w   #RECIP_WORDS,r4
        bls     6b
        mov.w   #EXP_ADDR,r2            ; the read-back of Y:0x200: the table's first word, or the program is not up
        mov.w   #0x0080,e2
        jsr     @hs:24
        bcs     s_dsp
        mov.w   #0x0101,r1
        jsr     @wait:24
        bcs     s_dsp
        mov.b   @(TXH:16,er5),r1h
        mov.b   @(TXM:16,er5),r1l
        mov.b   @(TXL:16,er5),r0l
        mov.l   #EXP_AT,er4
        mov.b   @er4+,r0h
        cmp.b   r0h,r1h
        bne     s_dsp
        mov.b   @er4+,r0h
        cmp.b   r0h,r1l
        bne     s_dsp
        mov.b   @er4,r0h
        cmp.b   r0h,r0l
        bne     s_dsp
        ; the stock program answers: hand it back to the stock code
        jsr     @forget:24
        sub.b   r0l,r0l
        mov.b   r0l,@dl_gate:32
        jsr     @S_VOICES:24            ; 0x4EF6: b320 = 8, 0x630C, 0x754C, b326/b3ec/b327/b321 = 0, 0x7738 (Y:0x2D)
        mov.b   @A_2C:32,r6h
        beq     7f
        jsr     @S_2C:24                ; 0x7750: Y:0x2C = r6h
7:      mov.b   #0x1F,r6l               ; 0x336E-0x3378: the volume knob's reading, halved, to 0x3572 (X:0x13)
        jsr     @S_KNOB:24
        shlr.b  r6l
        mov.b   r6l,r6h
        jsr     @S_VOLUME:24
        jsr     @S_PROGRAM:24           ; 0x4228 (0x4214 after its copy): 0x4A3E, 0x4470, 0x76F6 (Y:0x2B = 1), 0x7528
        jsr     @S_75D4:24
        sub.b   r6l,r6l
        jsr     @S_PART:24              ; 0x69FA, part 0 (no voice is active after 0x630C: it sends nothing)
        jsr     @S_COPY:24              ; 0x6C18: the part to 0xA65E (no voice active: nothing sent)
        mov.b   @A_CTL1:32,r0l
        mov.b   @A_CTL2:32,r0h
        or.b    r0h,r0l
        mov.b   @A_CTL3:32,r0h
        or.b    r0h,r0l
        beq     8f
        jsr     @S_CTRL:24              ; 0x5220: X:0x14-0x16
8:      sub.l   er0,er0
        jmp     @dl_out:24
