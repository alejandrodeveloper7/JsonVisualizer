using System;
using System.IO;
using System.Text;

class P {
  static void Main(string[] a) {
    using var f = File.Create(Path.Combine(a[0], "save_binarywriter.dat"));
    using var w = new BinaryWriter(f, Encoding.UTF8);
    w.Write(3);                         // version
    w.Write("Aria Ñandú");              // playerName
    w.Write(87.5f);                     // hp
    w.Write(0.1f);                      // speed
    w.Write(1234.56);                   // money
    w.Write(true);                      // alive
    w.Write(9007199254740993L);         // bigNumber
    w.Write(19.99m);                    // price
    w.Write('€');                       // currency
    w.Write(1.5f); w.Write(-2.25f); w.Write(0f);   // position
    var items = new (int id, string name, short qty)[] { (1, "sword", 1), (2, "potion", -5) };
    w.Write(items.Length);
    foreach (var it in items) { w.Write(it.id); w.Write(it.name); w.Write(it.qty); }
    w.Write((ushort)3); w.Write(new byte[] { 1, 0, 1 });   // flags
    w.Write(4); w.Write(new byte[] { 0, 1, 2, 255 });      // thumb
    w.Write(2); w.Write(100); w.Write(250);                // nscores + scores
    w.Write7BitEncodedInt(2); w.Write("x"); w.Write("y");  // tags
    w.Write((byte)42); w.Write(-7L); w.Write(ulong.MaxValue);
  }
}
