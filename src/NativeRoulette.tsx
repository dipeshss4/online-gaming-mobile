import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ApiError, Balance, Game, PlayResult, request } from './api';
import { PendingBet, readPending, savePending, clearPending } from './pendingBet';
import { s } from './styles';
import { Tap } from './Tap';
import { feel } from './theme';
import { Win, WinCelebration } from './WinCelebration';
import { BigWin } from './fx/BigWin';
import { sound } from './sound';
import { GameShell, PayRow, Rules } from './GameShell';
import { playOut, usePace } from './playControls';

const order = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const red = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
/** Chip values in the same colours as the website's table. */
const CHIP_COLORS = ['#3c7bff','#ff3cac','#8a3cff','#13a95a','#ff7a1a'];
const color = (n:number) => n===0?'#226548':red.has(n)?'#a73542':'#171820';
/** The rendered wheel (scripts/render-roulette.py): the turning rotor, the fixed bowl and the ball, all at one scale.
 * The ball runs on the track at TRACK and rests in a pocket at POCKET, as fractions of the wheel's width. */
const ROTOR = require('../assets/roulette/ROTOR.png'), BOWL = require('../assets/roulette/BOWL.png'), BALL = require('../assets/roulette/BALL.png');
const TRACK = .425, POCKET = .2735, BALL_SIZE = .034, STEP = 360 / 37;
const outside = ['red','black','odd','even','low','high','dozen-1','dozen-2','dozen-3'];
const label = (key:string) => ({low:'1–18',high:'19–36','dozen-1':'1st 12','dozen-2':'2nd 12','dozen-3':'3rd 12'}[key] || key.replace('number-','').toUpperCase());
type Chip = { key: string; cents: number };
const sum = (chips: Chip[]) => chips.reduce((a, b) => a + b.cents, 0);
const ticketOf = (chips: Chip[]) => chips.reduce<Record<string, number>>((all, c) => ({ ...all, [c.key]: (all[c.key] || 0) + c.cents }), {});
/** What each spot was paid, in cents, from the round's own breakdown: MULTI:…, then spot:stake:paid for each. */
const paidSpots = (symbols: string[]) => {
  const at = symbols.findIndex(symbol => symbol.startsWith('MULTI:'));
  return Object.fromEntries(at < 0 ? [] : symbols.slice(at + 1).map(item => item.split(':')).filter(([, , paid]) => Number(paid) > 0).map(([spot, , paid]) => [spot, Math.round(Number(paid) * 100)]));
};
export function NativeRoulette({game,token,userId,initialBalance,onClose,onSettled}:{game:Game;token:string;userId:string;initialBalance:Balance|null;onClose:()=>void;onSettled:()=>void}) {
  // Ticket amounts are integer cents; only convert at the API boundary.
  const [placed,showPlaced]=useState<Chip[]>([]),[last,setLast]=useState<Chip[]>([]),[chip,setChip]=useState(Math.round(game.minStake*100));
  const [pending,setPending]=useState<PendingBet|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [result,setResult]=useState<PlayResult|null>(null),[wallet,setWallet]=useState(initialBalance),[reduced,setReduced]=useState(false);
  const [win,setWin]=useState<Win|null>(null);
  const locked=useRef(false),alive=useRef(true);
  // The rotor's turn, the ball's angle against the rotor (it runs the other way) and its distance from the centre.
  const rotation=useRef(new Animated.Value(0)).current,rel=useRef(new Animated.Value(0)).current,radius=useRef(new Animated.Value(POCKET)).current;
  const at=useRef({w:0,rel:0});
  const play=usePace(game);
  // After a round the felt still shows its chips, what they were paid and which lost, until the next chip is placed.
  const total=sum(placed),onTable=result?last:placed,ticket=ticketOf(onTable),paid:Record<string,number>=result?paidSpots(result.symbols):{};
  const limit=Math.round(Math.min(game.maxStake,1000)*100);
  // The chips as they are this instant: taps can come faster than the screen redraws, and neither the next chip nor
  // the bet that is sent may miss one.
  const now=useRef<Chip[]>([]),setPlaced=(chips:Chip[])=>{now.current=chips;showPlaced(chips);};
  /** Puts these chips on the felt, if the table's limit and the balance allow. */
  function put(chips:Chip[]){
    if(locked.current||busy||pending)return;
    if(sum(chips)>limit){setError('This ticket exceeds the game stake limit.');return;}
    if(wallet&&sum(chips)>Math.round(wallet.balance*100)){setError('Insufficient available balance.');return;}
    sound.play('tap');setError('');setResult(null);setWin(null);setPlaced(chips);
  }
  useEffect(()=>{alive.current=true;readPending(userId).then(p=>{if(alive.current){setPending(p);setReady(true);}}).catch(()=>setError('Cannot read saved bet. Play is locked.'));AccessibilityInfo.isReduceMotionEnabled().then(setReduced);const l=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced);return()=>{alive.current=false;l.remove();rotation.stopAnimation();rel.stopAnimation();radius.stopAnimation();};},[]);
  const add=(key:string)=>put([...now.current,{key,cents:chip}]);
  async function spin(){
    if(locked.current||!ready||(pending&&pending.gameCode!==game.code))return;
    const total=sum(now.current);
    if(!pending&&(!total||total<game.minStake*100)){setError('Add at least one bet before spinning.');return;}
    if(!pending&&(!wallet||total>Math.round(wallet.balance*100))){setError('Insufficient available balance.');return;}
    locked.current=true;play.pace.begin();setBusy(true);setError('');setResult(null);setWin(null);const mine=now.current;
    let sent=false;
    try{
      const bet:PendingBet=pending||{gameCode:game.code,requestId:randomUUID(),stake:sum(mine)/100,selections:Object.entries(ticketOf(mine)).sort(([a],[b])=>a.localeCompare(b)).map(([selection,cents])=>({selection,stake:cents/100}))};
      if(!bet.selections?.length)throw new Error('Saved request is not a roulette ticket. Reconcile it before playing.');
      await savePending(userId,bet);setPending(bet);sent=true;
      const data=await request<PlayResult>(`/api/games/${encodeURIComponent(game.code)}/play`,token,{requestId:bet.requestId,stake:bet.stake,selections:bet.selections});
      const number=Number(data.symbols?.[0]);
      if(data.requestId!==bet.requestId||data.gameCode!==game.code||!Number.isInteger(number)||number<0||number>36)throw new Error('Unexpected server result. Recover this ticket.');
      if(!alive.current)return;
      // The rotor eases round clockwise while the ball runs anticlockwise on the track, drops over the deflectors,
      // bounces between the frets and comes to rest in the server's pocket, riding round with the rotor.
      sound.play('spin');
      const pocket=order.indexOf(number)*STEP, w0=at.current.w, rel0=at.current.rel;
      const wEnd=w0+360*2+137, relEnd=rel0-360*7-(((rel0-pocket)%360)+360)%360;
      radius.setValue(TRACK);
      const to=(value:Animated.Value,toValue:number,duration:number,easing:(t:number)=>number)=>Animated.timing(value,{toValue,duration,easing,useNativeDriver:true});
      // STOP drops the ball straight into the same pocket.
      await playOut(play.pace,reduced?1:5200,ms=>Animated.parallel([
        to(rotation,wEnd,ms,Easing.out(Easing.cubic)),to(rel,relEnd,ms,Easing.out(Easing.poly(2.2))),
        Animated.sequence([Animated.delay(ms*.55),to(radius,POCKET+.02,ms*.15,Easing.out(Easing.quad)),to(radius,POCKET,ms*.3,Easing.bounce)]),
      ]),()=>Animated.parallel([to(rotation,wEnd,450,Easing.out(Easing.quad)),to(rel,relEnd,450,Easing.out(Easing.quad)),to(radius,POCKET,450,Easing.in(Easing.quad))]));
      at.current={w:wEnd,rel:relEnd};sound.play('reel-land');
      if(!alive.current)return;
      await clearPending(userId);setPending(null);setResult(data);setWallet({...wallet,balance:data.balance,currency:data.currency});if(mine.length)setLast(mine);else setLast((bet.selections??[]).map(x=>({key:x.selection,cents:Math.round(x.stake*100)})));setPlaced([]);
      feel(data.payout>0?'win':'tap');sound.result(data.payout>0?data.multiplier:0);
      play.pace.report({payout:data.payout,stake:data.stake,multiplier:data.multiplier});
      // Getting no more than the bet back is not a win to celebrate.
      if(data.payout>data.stake)setWin({payout:data.payout,stake:data.stake,multiplier:data.multiplier,currency:data.currency,id:data.betId});
      onSettled();
    }catch(e){if(!alive.current)return;if(!pending&&e instanceof ApiError&&[400,401,403,404,422,429].includes(e.status))await clearPending(userId).then(()=>setPending(null)).catch(()=>{});setError(`${e instanceof Error?e.message:'Unable to spin'}${sent?' Recover uses the same ticket ID, not a new bet.':''}`);onSettled();}
    finally{locked.current=false;if(alive.current)setBusy(false);}
  }
  // A table square: tap to add the chip. Its stake shows on it; the ticket is the squares with chips.
  const square=(key:string,w:number,h:number,text=label(key))=><Tap key={key} accessibilityRole="button" accessibilityLabel={`Bet ${label(key)}`} accessibilityState={{disabled:busy||!!pending}} onPress={()=>add(key)}
    style={[r.square,{width:w,height:h,backgroundColor:key.startsWith('number-')?color(Number(key.slice(7))):'#144837'},!!ticket[key]&&r.squareOn,!!paid[key]&&r.squarePaid]}>
    <Text style={[r.number,{fontSize:Math.max(11,Math.min(16,h*.38))}]} numberOfLines={1} adjustsFontSizeToFit>{text}</Text>
    {!!paid[key]&&<Text style={r.paid} numberOfLines={1}>+{(paid[key]/100).toFixed(2)}</Text>}
    {!!ticket[key]&&!paid[key]&&<View style={[r.chipOn,!!result&&r.chipLost]}><Text style={r.chipOnText}>{(ticket[key]/100).toFixed(ticket[key]%100?2:0)}</Text></View>}
  </Tap>;
  const chips=[...new Set([game.minStake,1,5,10,25])].filter(n=>n>=game.minStake&&n<=game.maxStake);
  const number=result?Number(result.symbols[0]):null;
  // On an upright phone the chips take the console's first row, so the table keeps the height.
  const window=useWindowDimensions(), upright=window.height>window.width&&window.width<600;
  // The chips share that row with UNDO, CLEAR and ×2 (about 141 with the gaps), so they shrink to what is left.
  const chipSize=upright?Math.max(32,Math.min(42,Math.floor((window.width-31-141)/chips.length)-3)):42;
  const status=busy?'NO MORE BETS · WHEEL SPINNING':result?`${number} ${number===0?'GREEN':red.has(number!)?'RED':'BLACK'} · ${result.payout>result.stake?`WIN ${result.payout.toFixed(2)}`:result.payout>0?`${result.payout.toFixed(2)} BACK OF ${result.stake.toFixed(2)}`:'NO WIN'}`:total?`TICKET ${(total/100).toFixed(2)} · ${Object.keys(ticket).length} ${Object.keys(ticket).length===1?'BET':'BETS'}`:'TAP THE TABLE TO PLACE CHIPS';
  return <GameShell game={game} balance={wallet} onBack={onClose} backDisabled={busy} status={status}
    notice={error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:pending&&!busy?`Pending ticket: ${pending.gameCode} · ${pending.stake.toFixed(2)}.${pending.gameCode!==game.code?' Open that game to recover it.':' SPIN resends this exact ticket.'}`:undefined}
    overlay={<><WinCelebration win={win}/><BigWin win={win}/></>}
    info={<>{game.engine?.paytable?.map((p,i)=><PayRow key={i} label={p.label} pays={`${p.multiplier}×`}/>)}<Text style={s.small}>One spin settles every chip together. Returns include stakes. Zero loses every outside bet.</Text><Rules rules={game.engine?.rules}/></>}
    play={{...play,stake:pending?.stake??total/100,rules:{...play.rules,autoplay:{...play.rules.autoplay,enabled:false}}}}
    win={(result?.payout??0).toFixed(2)}
    spin={{busy,label:pending?'RECOVER':'SPIN',accessibilityLabel:pending?'Recover ticket':'Spin',onPress:spin,disabled:busy||!ready||(!pending&&!total)||(!!pending&&pending.gameCode!==game.code)}}
    bet={<View style={[r.bets,upright&&{gap:4}]}>
      <View style={[r.chips,upright&&{gap:3}]} accessibilityLabel="Chip value">{chips.map((n,i)=><Tap key={n} accessibilityRole="button" accessibilityLabel={`Chip ${n}`} accessibilityState={{selected:chip===Math.round(n*100)}} disabled={busy||!!pending} onPress={()=>{sound.play('tap');setChip(Math.round(n*100));}}
        style={[r.chip,{width:chipSize,height:chipSize,borderRadius:chipSize/2,backgroundColor:CHIP_COLORS[i%CHIP_COLORS.length]},chip===Math.round(n*100)&&r.chipSelected]}><Text style={[r.chipText,chipSize<38&&{fontSize:12}]} numberOfLines={1}>{n}</Text></Tap>)}</View>
      {!placed.length&&last.length>0?<Tap haptic="select" accessibilityLabel="Bet the same again" disabled={busy||!!pending} onPress={()=>put(last)} style={[r.clear,r.rebet,(busy||!!pending)&&{opacity:.45}]}><Text style={r.clearText}>REBET {(sum(last)/100).toFixed(2)}</Text></Tap>
        :([['UNDO','Take back the last chip',()=>put(now.current.slice(0,-1))],['CLEAR','Clear ticket',()=>put([])],['×2','Double every chip',()=>put([...now.current,...now.current])]] as const).map(([text,hint,act])=>
          <Tap key={text} haptic="select" accessibilityLabel={hint} disabled={busy||!!pending||!total} onPress={act} style={[r.clear,upright&&{paddingHorizontal:3},(busy||!!pending||!total)&&{opacity:.45}]}><Text style={r.clearText}>{text}</Text></Tap>)}
      {!upright&&<View style={r.total}><Text style={r.totalLabel}>BET</Text><Text style={r.totalValue}>{(pending?.stake??sum(onTable)/100).toFixed(2)}</Text></View>}
    </View>}>
    {stage=>{
      // Sideways: the wheel beside a 3 by 12 table, as on a casino felt. Upright: the felt turns on its side (12 rows of
      // three) with the wheel and the even-money bets in a column beside it, so every square stays big enough to tap.
      const wide=stage.width>stage.height*1.15;
      const wheelView=(px:number)=>{
        const ball=Animated.add(rotation,rel);
        return <View style={{width:px,height:px,overflow:'hidden'}} accessibilityRole="image" accessibilityLabel={number===null?'European roulette wheel':`Wheel stopped on ${number}`}>
          <Image source={BOWL} style={{position:'absolute',width:px,height:px}} resizeMode="contain"/>
          <Animated.Image source={ROTOR} style={{position:'absolute',width:px,height:px,transform:[{rotate:rotation.interpolate({inputRange:[0,360],outputRange:['0deg','360deg'],extrapolate:'extend'})}]}} resizeMode="contain"/>
          {/* The ball: a layer the size of the wheel turned to the ball's angle, the ball moved up from the centre by its radius. */}
          <Animated.View pointerEvents="none" style={{position:'absolute',width:px,height:px,transform:[{rotate:ball.interpolate({inputRange:[0,360],outputRange:['0deg','360deg'],extrapolate:'extend'})}]}}>
            <Animated.Image source={BALL} style={{position:'absolute',left:px*(.5-BALL_SIZE/2),top:px*(.5-BALL_SIZE/2),width:px*BALL_SIZE,height:px*BALL_SIZE,transform:[{translateY:Animated.multiply(radius,-px)}]}}/>
          </Animated.View>
          {number!==null&&!busy&&<View style={[r.result,{left:px*.43,top:px*.43,width:px*.14,height:px*.14,borderRadius:px*.07,backgroundColor:color(number)}]}><Text style={[r.resultText,{fontSize:Math.max(14,px*.06)}]}>{number}</Text></View>}
        </View>;
      };
      if(wide){
        const wheel=Math.floor(Math.min(stage.height-16,stage.width*.32))-6;
        const tableW=stage.width-wheel-28;
        // 13.2 cells across (zero is 1.2), 13 gaps of 2px and the table's 4px padding and 2px border on each side.
        const cellW=Math.floor((tableW-12-26-8)/13.2), cellH=Math.floor(Math.min(cellW*1.25,(stage.height-24)/5));
        return <View style={r.layout}>
          {wheelView(wheel)}
          <View style={r.table}>
            <View style={{flexDirection:'row',gap:2}}>
              {square('number-0',Math.floor(cellW*1.2),cellH*3+4)}
              <View style={{gap:2}}>{[3,2,1].map(row=><View key={row} style={{flexDirection:'row',gap:2}}>{Array.from({length:12},(_,col)=>square(`number-${col*3+row}`,cellW,cellH))}</View>)}</View>
            </View>
            <View style={{flexDirection:'row',gap:2,marginLeft:Math.floor(cellW*1.2)+2}}>{['dozen-1','dozen-2','dozen-3'].map(k=>square(k,cellW*4+6,Math.floor(cellH*.9)))}</View>
            <View style={{flexDirection:'row',gap:2,marginLeft:Math.floor(cellW*1.2)+2}}>{['low','even','red','black','odd','high'].map(k=>square(k,cellW*2+2,Math.floor(cellH*.9)))}</View>
          </View>
        </View>;
      }
      // Upright: twelve rows of three down the stage's height.
      const side=Math.floor(Math.min(130,stage.width*.32)), cellH=Math.floor((stage.height-24)/12);
      const cellW=Math.floor((stage.width-side-24-12-6)/3.6);
      return <View style={[r.layout,{alignItems:'flex-start'}]}>
        <View style={r.table}>
          <View style={{flexDirection:'row',gap:2}}>
            <View style={{gap:1}}>
              {Array.from({length:12},(_,row)=><View key={row} style={{flexDirection:'row',gap:1}}>{[1,2,3].map(col=>square(`number-${row*3+col}`,cellW,cellH))}</View>)}
            </View>
            <View style={{gap:2}}>{['dozen-1','dozen-2','dozen-3'].map(k=>square(k,Math.floor(cellW*.6),cellH*4+3,['1st','2nd','3rd'][Number(k.slice(6))-1]))}</View>
          </View>
        </View>
        <View style={{width:side,gap:4,alignItems:'center'}}>
          {wheelView(side)}
          {/* Zero sits with the wheel, so the twelve rows of the felt get the whole height. */}
          {square('number-0',side,Math.max(44,cellH))}
          {['low','even','red','black','odd','high'].map(k=>square(k,side,Math.max(40,Math.floor(cellH*.9))))}
        </View>
      </View>;
    }}
  </GameShell>;
}
const r=StyleSheet.create({
  layout:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:12},
  result:{position:'absolute',alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'#ffe45c'},
  resultText:{color:'#fff',fontWeight:'900',fontSize:20},
  table:{padding:4,gap:2,borderRadius:12,borderWidth:2,borderColor:'#e7c888',backgroundColor:'#103629'},
  square:{borderWidth:1,borderColor:'#e7c88866',alignItems:'center',justifyContent:'center',borderRadius:3},
  squareOn:{borderColor:'#ffe45c',borderWidth:2},
  number:{color:'#fff1d5',fontWeight:'800'},
  chipOn:{position:'absolute',minWidth:24,height:24,paddingHorizontal:3,borderRadius:12,backgroundColor:'#ffd23f',borderWidth:2,borderColor:'#fff',alignItems:'center',justifyContent:'center'},
  chipOnText:{color:'#3b1600',fontWeight:'900',fontSize:11},
  bets:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6},
  chips:{flexDirection:'row',gap:4},
  squarePaid:{borderColor:'#fff',borderWidth:2,backgroundColor:'#c8860a'},
  paid:{position:'absolute',bottom:1,alignSelf:'center',color:'#fff',fontSize:11,fontWeight:'900',textShadowColor:'#000',textShadowRadius:3},
  chipLost:{opacity:.4},
  rebet:{minWidth:110,backgroundColor:'#144837'},
  chip:{width:42,height:42,borderRadius:21,borderWidth:3,borderStyle:'dashed',borderColor:'#ffffffaa',alignItems:'center',justifyContent:'center'},
  chipSelected:{borderColor:'#ffd23f',borderStyle:'solid',transform:[{scale:1.1}]},
  chipText:{color:'#fff',fontWeight:'900',fontSize:14},
  clear:{minHeight:44,minWidth:40,paddingHorizontal:7,borderRadius:12,borderWidth:1.5,borderColor:'#e7c888',alignItems:'center',justifyContent:'center'},
  clearText:{color:'#ffe3a1',fontWeight:'900',fontSize:11,letterSpacing:.5},
  total:{alignItems:'center',minWidth:52},
  totalLabel:{color:'#ff9a6a',fontSize:11,fontWeight:'900',letterSpacing:2},
  totalValue:{color:'#ffe45c',fontSize:20,fontWeight:'900'},
});
