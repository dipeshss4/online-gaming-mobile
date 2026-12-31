import React, { useState } from 'react';
import { Image, ImageBackground, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { API_URL, Game } from './api';
import { s } from './styles';
import { LoginFilm } from './LoginFilm';
import { Tap } from './Tap';
import { grad } from './theme';
import { artOf, CASINO, TILE_RATIO, tileOf } from './casinoArt';

export type Site = { platformName: string; registrationEnabled: boolean; maintenanceMode: boolean; content: {
  brand: { logoGlyph: string; logoImageId?: string; tagline: string; creditsLabel: string; demoBadge: string; legalNotice: string; footerNote: string };
  signIn: { formKicker: string; loginTitle: string; loginSubtitle: string; registerTitle: string; registerSubtitle: string; registrationClosed: string };
  promo?: import('./Popups').Promo; sound?: import('./sound').SiteSound; season?: import('./Season').Season;
  lobby: { welcomeLabel: string; heroEnabled: boolean; featuredGameCode: string; heroEyebrow: string; heroHeadline: string; heroAccent: string; heroBody: string; heroNote: string; heroArtLabel: string; quickLinkTitle: string; quickLinkBody: string; libraryEyebrow: string; defaultBadge: string };
} };
const serif = Platform.OS === 'android' ? 'serif' : 'Georgia';
const classic = ['7','BAR','CHERRY','LEMON','BELL','GRAPE','ORANGE','WATERMELON','STAR'];
const fire = ['JADE_LION','RED_LANTERN','JADE_COMPASS','CRANE','KOI','FLAME_LOTUS'];
export function SymbolArt({ symbol, size = 80 }: { symbol: string; size?: number }) {
  // Devil Heart calls its 7 SEVEN; posters and tiles draw it with the shared 7.
  if (symbol === 'SEVEN') symbol = '7';
  const special = fire.includes(symbol), atlas = special ? fire : classic, index = atlas.indexOf(symbol);
  if (index < 0) return <Text style={{ color: '#ffd23f', fontSize: size / 3, textAlign: 'center' }}>{symbol.replaceAll('_',' ')}</Text>;
  return <View accessibilityLabel={symbol} style={{ width: size, height: size, overflow: 'hidden' }}><Image source={special ? require('../assets/web/lucky-fire-blitz-symbols-v1.png') : require('../assets/web/slot-symbols.png')} style={{ position: 'absolute', width: size * 3, height: size * (special ? 2 : 3), left: -(index % 3) * size, top: -Math.floor(index / 3) * size }} /></View>;
}
/** A game's art: its own 3D render (src/casinoArt.ts) where it has one, else its featured 3D slot symbol. */
export function GameArt({ game, size }: { game: Game; size: number }) {
  const art = artOf(game);
  return art ? <Image source={art} style={{ width: size * 1.15, height: size }} resizeMode="contain" accessibilityLabel={game.name} />
    : <SymbolArt symbol={game.featuredSymbol || '7'} size={size} />;
}
/** The logo, as on the website: the uploaded image, else the typed logo mark, else the Loot777x coin. */
function LogoBadge({ brand }: { brand: Site['content']['brand'] }) {
  if (brand.logoImageId) return <Image source={{ uri: `${API_URL}/api/media/${brand.logoImageId}` }} style={w.logoImage} accessibilityIgnoresInvertColors />;
  if (brand.logoGlyph) return <LinearGradient colors={['#fff0b4','#ad7c21']} style={w.logo}><Text style={w.logoText}>{brand.logoGlyph}</Text></LinearGradient>;
  return <Image source={LOOT777X_MARK} style={w.logoImage} accessibilityIgnoresInvertColors />;
}
const LOOT777X_MARK = require('../assets/brand/loot777x-mark.png');
export function Brand({ site }: { site: Site }) { return <View style={w.brand}><LogoBadge brand={site.content.brand} /><View style={w.brandLines}><Text numberOfLines={1} style={w.brandText}>{site.platformName.toUpperCase()}</Text><Text numberOfLines={1} style={w.tagline}>{site.content.brand.tagline}</Text></View></View>; }
export function AuthLook({ site, children }: { site: Site; children: React.ReactNode }) {
  const {width,height}=useWindowDimensions(), [box,setBox]=useState<{width:number;height:number}|null>(null);
  // Sideways the film fills the screen and the form stands on glass at the right, over its darker side.
  if(width>height) return <View style={{flex:1,backgroundColor:'#0b0314'}} onLayout={e=>setBox(e.nativeEvent.layout)}>{!!box&&<LoginFilm width={box.width} height={box.height}/>}
    <LinearGradient pointerEvents="none" colors={['#0b031400','#0b031488','#0b0314e0']} locations={[.35,.6,1]} start={{x:0,y:.5}} end={{x:1,y:.5}} style={StyleSheet.absoluteFill}/>
    <Text style={[s.small,{position:'absolute',left:14,bottom:8,width:'50%',color:'#ffe9c4',textShadowColor:'#000',textShadowRadius:6,textShadowOffset:{width:0,height:1}}]}>{site.content.brand.legalNotice}</Text>
    <ScrollView style={{alignSelf:'flex-end',width:Math.max(320,Math.min(440,width*.42))}} contentContainerStyle={{flexGrow:1,justifyContent:'center',padding:12}} keyboardShouldPersistTaps="handled">
      <View style={[w.form,w.glass]}><Brand site={site}/>{children}</View></ScrollView></View>;
  return <ScrollView style={{backgroundColor:'#12062b'}} contentContainerStyle={{paddingBottom:30}} keyboardShouldPersistTaps="handled"><View style={{height:362,overflow:'hidden'}}><LoginFilm width={width} height={362}/><LinearGradient colors={['#12062b66','#12062b00','#12062b']} locations={[0,.35,1]} style={{flex:1,padding:24}}><Brand site={site}/></LinearGradient></View><View style={w.form}>{children}</View><Text style={[s.small,{textAlign:'center',padding:24}]}>{site.content.brand.legalNotice}</Text></ScrollView>;
}
const kind = (game: Game) => game.engine?.layout === 'ROULETTE' || game.engine?.layout === 'BLACKJACK' || game.engine?.layout === 'COIN_LADDER' || game.engine?.layout === 'MINES_5X5' || game.engine?.layout === 'PEG_DROP' ? 'Table games' : game.engineType === 'CRASH' || game.engine?.layout === 'FISH' ? 'Arcade' : 'Slots';
export function WebLobby({site,games,onPlay}: {site:Site;games:Game[];onPlay:(g:Game)=>void}) {
  const {width,height}=useWindowDimensions();
  const landscape=width>height;
  const [search,setSearch]=useState(''), [category,setCategory]=useState('All games'), [favorites,setFavorites]=useState<string[]>([]);
  const copy=site.content.lobby, featured=games.find(g=>g.code===copy.featuredGameCode)||games[0];
  const cardWidth=Math.max(164,Math.min(240,Math.floor((width-132)/3)));
  const visible=games.filter(g=>g.name.toLowerCase().includes(search.toLowerCase())&&(category==='All games'||category===kind(g)||(category==='Favorites'&&favorites.includes(g.code))));
  const artSize=Math.max(54,Math.min(150,height-306));
  if(landscape) return <View style={{gap:10}}>
    <View style={w.spread}><View><Text style={w.eyebrow}>THE GAME ROOM</Text><Text style={[s.title,{fontFamily:serif,fontSize:22}]}>Find your favorite.</Text></View><TextInput accessibilityLabel="Search games" value={search} onChangeText={setSearch} placeholder="Search games" placeholderTextColor="#aaa0b9" style={[s.input,{width:Math.min(220,width*.25),minHeight:44,padding:10,fontSize:13}]}/></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>{['All games','Arcade','Slots','Table games','Favorites'].map(c=><Tap key={c} haptic="select" accessibilityRole="tab" accessibilityState={{selected:c===category}} onPress={()=>setCategory(c)} style={[w.category,{minHeight:44,paddingVertical:12,paddingHorizontal:14,borderRadius:22},c===category&&{backgroundColor:'#ffd23f',borderColor:'#ffd23f'}]}><Text style={{color:c===category?'#3b1600':'#e6dcff',fontSize:12,fontWeight:'700'}}>{c}</Text></Tap>)}</ScrollView>
    <ScrollView key={category+search} horizontal showsHorizontalScrollIndicator={false} snapToInterval={cardWidth+12} decelerationRate="fast" contentContainerStyle={{gap:12,paddingVertical:2,paddingRight:12}}>
      {visible.map((game,index)=><LinearGradient key={game.code} colors={kind(game)==='Table games'?['#1b8fb0','#0c2440']:game.theme==='FRUIT'?['#12c98c','#073a33']:index%2?['#8a3cff','#2a0f6e']:['#ff3c7a','#4a0a35']} style={{width:cardWidth,borderRadius:14,borderWidth:1,borderColor:'#ffd23f88',overflow:'hidden'}}>
        <Tap haptic="heavy" accessibilityLabel={`Play ${game.name}`} onPress={()=>onPlay(game)} style={{alignItems:'center',padding:10}}>
          <View style={{width:'100%',height:18}}><Text style={[w.badge,{textAlign:'left',letterSpacing:1}]}>{kind(game).toUpperCase()}</Text></View>
          <View style={{height:artSize,alignItems:'center',justifyContent:'center',width:'100%'}}><View style={{position:'absolute',width:artSize,height:artSize,borderRadius:artSize,borderWidth:1,borderColor:'#f4d28b33',backgroundColor:'#f4d28b09'}}/><GameArt game={game} size={artSize}/></View>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[w.posterTitle,{fontSize:20,height:27,marginVertical:4,width:'100%'}]}>{game.name}</Text>
          <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',width:'100%',borderTopWidth:1,borderTopColor:'#ffffff15',paddingTop:4,minHeight:32}}><Text style={{color:'#ccbfca',fontSize:11}}>From {game.minStake.toFixed(2)}</Text><Text style={{color:'#ffd23f',fontWeight:'800',fontSize:12}}>PLAY  ›</Text></View>
        </Tap>
        <Tap haptic="select" accessibilityLabel={`Favorite ${game.name}`} accessibilityState={{selected:favorites.includes(game.code)}} onPress={()=>setFavorites(previous=>previous.includes(game.code)?previous.filter(c=>c!==game.code):[...previous,game.code])} style={{position:'absolute',right:0,top:0,width:44,height:44,alignItems:'center',justifyContent:'center'}}><Text style={{color:'#ffd23f',fontSize:22}}>{favorites.includes(game.code)?'♥':'♡'}</Text></Tap>
      </LinearGradient>)}
    </ScrollView>
    <View style={w.spread}><Text style={s.small}>{visible.length} games · Swipe to explore →</Text><Text style={s.small}>Demo credits · No cash value</Text></View>
    {!visible.length&&<Text style={s.muted}>No games in this selection. Try All games or another search.</Text>}
  </View>;
  return <>
    <View style={w.spread}><Text style={w.eyebrow}>{copy.welcomeLabel}</Text><Text style={w.eyebrow}>● {site.content.brand.demoBadge}</Text></View>
    {copy.heroEnabled&&featured&&category==='All games'&&!search&&<LinearGradient colors={[...grad.hero]} start={{x:0,y:0}} end={{x:1,y:1}} style={[w.hero,landscape&&{minHeight:190,padding:16}]}><Image source={CASINO.floor} resizeMode="cover" style={w.heroFloor}/><LinearGradient colors={['#2a0a50f0','#4a0a5aa8','#2a0a5040']} start={{x:0,y:.5}} end={{x:1,y:.5}} style={StyleSheet.absoluteFill}/><View style={{flex:1.4,zIndex:1}}><Text style={[w.eyebrow,w.onHero]}>{copy.heroEyebrow}</Text><Text style={[w.headline,landscape&&{fontSize:25,lineHeight:27,marginVertical:8}]}>{copy.heroHeadline}{'\n'}<Text style={{color:'#ffe45c',fontStyle:'italic'}}>{copy.heroAccent}</Text></Text><Text style={w.heroBody}>{copy.heroBody.replaceAll('{game}',featured.name)}</Text><Tap haptic="heavy" onPress={()=>onPlay(featured)}><LinearGradient colors={[...grad.cta]} start={{x:0,y:0}} end={{x:1,y:1}} style={w.discover}><Text style={{fontSize:14,fontWeight:'700',color:'#3b1600'}}>Discover {featured.name} ↗</Text></LinearGradient></Tap><Text style={[w.eyebrow,w.onHero,{marginTop:8}]}>{copy.heroNote}</Text></View><View style={w.heroArt}><Image source={CASINO.crown} style={{position:'absolute',top:0,width:64,height:44}} resizeMode="contain"/>{tileOf(featured)&&!featured.presentation?.tileImageId?<Image source={tileOf(featured)!} style={{width:150,height:150/TILE_RATIO,borderRadius:12,borderWidth:2,borderColor:'#ffe58a',marginTop:34}} resizeMode="cover" accessibilityIgnoresInvertColors/>:<GameArt game={featured} size={118}/>}<Image source={CASINO.chips} style={{position:'absolute',bottom:96,right:-14,width:50,height:42}} resizeMode="contain"/><Image source={CASINO.coins} style={{position:'absolute',bottom:96,left:-14,width:50,height:40}} resizeMode="contain"/><Text numberOfLines={1} style={w.artLabel}>{featured.name}</Text><Text numberOfLines={2} style={[w.eyebrow,w.onHero,{width:'100%',textAlign:'center'}]}>{copy.heroArtLabel}</Text></View></LinearGradient>}
    <View style={w.quick}><Text style={{color:'#ff9ad6',fontSize:24}}>✦</Text><View><Text style={{color:'#d0c6b5',fontSize:14,fontWeight:'600'}}>{copy.quickLinkTitle}</Text><Text style={s.small}>{copy.quickLinkBody}</Text></View></View>
    <View style={w.spread}><View><Text style={w.eyebrow}>{copy.libraryEyebrow}</Text><Text style={[s.title,{marginTop:6}]}>{category==='All games'?'All Games':category}</Text></View><Text style={s.small}>{visible.length} games</Text></View>
    <TextInput accessibilityLabel="Search games" value={search} onChangeText={setSearch} placeholder="⌕  Search games" placeholderTextColor="#96909e" style={s.input}/>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7}}>{['All games','Arcade','Slots','Table games','Favorites'].map(c=><Tap key={c} haptic="select" accessibilityRole="tab" accessibilityState={{selected:c===category}} onPress={()=>setCategory(c)} style={[w.category,c===category&&{borderColor:'#ff9ad6',backgroundColor:'#ff3cac'}]}><Text style={{color:c===category?'#fff':'#d9ccf5',fontWeight:c===category?'800':'400',fontSize:12}}>{c}</Text></Tap>)}</ScrollView>
    <View style={s.grid}>{visible.map(game=><View key={game.code} style={{width:landscape?'23%':'48%',flexGrow:0}}><LinearGradient colors={game.theme==='FRUIT'||game.theme==='CITRUS'?['#12c98c','#0b7a66','#062a3a']:kind(game)==='Table games'?['#8a3cff','#4b1aa8','#1c0b4d']:['#ff3c7a','#b0105a','#3a0730']} style={w.poster}><Tap haptic="heavy" accessibilityLabel={`Play ${game.name}`} onPress={()=>onPlay(game)} style={[w.posterButton,landscape&&{minHeight:180,padding:8},!!tileOf(game)&&!game.presentation?.tileImageId&&{minHeight:0,padding:0}]}>{tileOf(game)&&!game.presentation?.tileImageId?<View style={w.posterTile}><Image source={tileOf(game)!} style={{width:'100%',height:'100%'}} resizeMode="cover" accessibilityIgnoresInvertColors/></View>:<><Text style={w.badge}>{game.presentation?.badge||copy.defaultBadge}</Text><View style={{marginTop:26,marginBottom:8,alignItems:'center',justifyContent:'center'}}><View style={w.posterSpot}/><GameArt game={game} size={100}/></View><Text style={w.posterTitle}>{game.name}</Text><Text style={w.badge}>{game.presentation?.tileSubtitle}</Text></>}</Tap><Tap haptic="select" accessibilityLabel={`Favorite ${game.name}`} accessibilityState={{selected:favorites.includes(game.code)}} onPress={()=>setFavorites(previous=>previous.includes(game.code)?previous.filter(c=>c!==game.code):[...previous,game.code])} style={w.heart}><Text style={{color:'#fff',fontSize:24}}>{favorites.includes(game.code)?'♥':'♡'}</Text></Tap></LinearGradient><Text style={w.caption}>{game.name}</Text><Text style={s.small}>{kind(game)} · From {game.minStake.toFixed(2)} credits</Text></View>)}</View>
    {!visible.length&&<Text style={s.muted}>{category==='Favorites'?'Tap the heart on a game to save it for this visit.':'No games found. Try another search.'}</Text>}
    <Text style={[s.small,{marginTop:16}]}>{site.content.brand.footerNote}</Text>
  </>;
}
const w=StyleSheet.create({
  brand:{flexDirection:'row',alignItems:'center',gap:8,flexShrink:1,minWidth:0},brandLines:{flexShrink:1,minWidth:0},logoImage:{width:36,height:36,borderRadius:18},logo:{width:33,height:37,borderRadius:9,alignItems:'center',justifyContent:'center'},logoText:{color:'#201707',fontSize:25,fontWeight:'800'},brandText:{color:'#f3e9d3',fontSize:12,letterSpacing:1.5,fontWeight:'700'},tagline:{fontSize:11,letterSpacing:.8,color:'#c9b8e8',marginTop:3},form:{marginHorizontal:24,marginTop:-42,padding:24,gap:18,borderWidth:1,borderColor:'#b56cff55',borderRadius:8,backgroundColor:'#1c0b3d'},glass:{marginTop:0,marginHorizontal:0,paddingHorizontal:16,paddingTop:12,paddingBottom:4,gap:7,borderRadius:18,borderColor:'#ffd23f66',backgroundColor:'#140628d9'},
  spread:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},eyebrow:{color:'#ff9ad6',fontSize:11,letterSpacing:1.1},onHero:{color:'#ffe3f4'},hero:{borderWidth:1.5,borderColor:'#ff9ad6aa',borderRadius:16,minHeight:250,padding:20,flexDirection:'row',overflow:'hidden'},headline:{fontFamily:serif,color:'#fff2db',fontSize:29,letterSpacing:-1,lineHeight:31,marginVertical:12},heroBody:{color:'#f6ecff',fontSize:13,lineHeight:19},discover:{borderRadius:999,padding:12,paddingHorizontal:16,marginTop:14,borderBottomWidth:3,borderBottomColor:'#b94d00'},heroArt:{flex:1,minWidth:0,alignItems:'center',justifyContent:'center',paddingTop:20},artLabel:{fontFamily:serif,fontStyle:'italic',fontSize:18,color:'#ffe45c',textAlign:'center',width:'100%'},quick:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:10,borderBottomWidth:1,borderBottomColor:'#ffffff12'},category:{borderWidth:1,borderColor:'#ffffff10',borderRadius:24,backgroundColor:'#22104a',paddingHorizontal:15,paddingVertical:13},poster:{borderRadius:14,overflow:'hidden',borderWidth:1.5,borderColor:'#ffd23f77'},posterTile:{alignSelf:'stretch',aspectRatio:TILE_RATIO,overflow:'hidden'},posterSpot:{position:'absolute',width:120,height:120,borderRadius:60,backgroundColor:'#ffecaa14',borderWidth:1,borderColor:'#ffecaa2a'},heroFloor:{position:'absolute',top:0,left:0,width:'130%',height:'100%',opacity:.55},posterButton:{minHeight:224,alignItems:'center',justifyContent:'flex-end',padding:12},badge:{fontSize:11,letterSpacing:.8,color:'#e6c9a1',textAlign:'center'},posterTitle:{fontFamily:serif,fontWeight:'900',fontStyle:'italic',fontSize:23,color:'#ffdf9d',textAlign:'center',marginBottom:8},heart:{position:'absolute',left:9,top:9,width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:20,borderWidth:1,borderColor:'#ffffff35',backgroundColor:'#ffffff24'},caption:{fontSize:12,fontWeight:'600',color:'#eee4d5',marginTop:10,marginBottom:4},
});
