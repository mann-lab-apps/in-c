declare module 'virtual:studio-manual' {
  type Block = { data: string; size: number }
  const packed: { start: Block; chapters: Block }
  export default packed
}
